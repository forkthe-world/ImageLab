// Layer Context Menu (Portaled, Compact Inline Bars + Viewport-Aware Flyout Submenus)
// -----------------------------------------------------------------------------------
// Description: Compact desktop-grade layer right-click menu with an inline Traits strip,
// unified Convert Layer entry (+ 1-click zero-dialog chip), inline Transform strip,
// auto-flipping flyout submenus (Layer Mask, Merge & Flatten, Export & Reuse), and Color Tags.

import {
	Box,
	ChevronRight,
	ClipboardPaste,
	Copy,
	FolderOutput,
	Scissors,
	Unlink2
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useT, useTr } from '../../../lib/i18n'
import { formatShortcut } from '../../../lib/shortcuts'
import { getLayerTypeInfo } from '../../../lib/layerClassification'
import {
	countActiveLayerFx,
	FX_CATALOG,
	getLayerFxItems,
	isLayerFxMasterEnabled,
	type FxKind
} from '../../../lib/layerFx/fxSchema'
import { hasAnyNonDefaultAdjustments } from '../../../lib/layerModules'
import { computeLayerScaleInfo } from '../../../lib/layerScaleBake'
import type { Layer, LayerColorTag, LayerConvertTarget } from '../../../lib/types'
import { LayerActionIcon } from '../StudioIcons'
import { clampContextMenuPos, TAG_SWATCH_HEX } from './layerPanelConstants'

type SubmenuId = 'fx' | 'mask' | 'merge' | 'reuse' | null

interface LayerContextMenuProps {
	layer: Layer
	x: number
	y: number
	containerWidth: number
	containerHeight: number
	multiCount: number
	docPixelArtMode?: boolean
	smartLinkedCount?: number
	canMergeDown: boolean
	alignPairLabel: string | null
	copyMapsLabel: string | null
	hasCopiedStyle: boolean
	hasCopiedLayers: boolean
	onClose: () => void
	onOpenLayerStyle: () => void
	onOpenLayerStyleKind: (kind: FxKind) => void
	onCopyLayerStyle: () => void
	onPasteLayerStyle: () => void
	onToggleLayerFxEnabled: () => void
	onClearLayerStyle: () => void
	onRename: () => void
	onSolo: () => void
	onDuplicate: () => void
	onCopy: () => void
	onCut: () => void
	onPaste: () => void
	onGroup: () => void
	onQuickConvert: (target: LayerConvertTarget) => void
	onOpenConvertDialog: () => void
	onWrapSmartContainer: () => void
	onEnterSmartContainer: () => void
	onUnpackSmartContainer: () => void
	onMakeSmartIndependent: () => void
	onTogglePixelSampling: () => void
	onBakeScale: () => void
	onToggleLock: () => void
	onMerge: () => void
	onCenter: () => void
	onFlipH: () => void
	onFlipV: () => void
	onRotate90: () => void
	onAutoAlign: () => void
	onToggleClip: () => void
	onToggleAlphaLock: () => void
	onToggleAiGuide: () => void
	onCopyMaps: () => void
	onAddMaskReveal: () => void
	onAddMaskHide: () => void
	onToggleMaskDisabled: () => void
	onInvertMask: () => void
	onFillMaskWhite: () => void
	onFillMaskBlack: () => void
	onLoadMaskSelection: () => void
	onApplyMask: () => void
	onClearMask: () => void
	onAddVectorMaskCircle: () => void
	onAddVectorMaskRounded: () => void
	onEditVectorMask: () => void
	onToggleVectorMaskDisabled: () => void
	onInvertVectorMask: () => void
	onRemoveVectorMask: () => void
	onSetColorTag: (tag: LayerColorTag) => void
	onStampVisible: () => void
	onFlattenVisible: () => void
	onCaptureRef: () => void
	onDefinePattern: () => void
	onExportLayerInStudio: () => void
	onQuickExport: () => void
	onExtractAdjustment: () => void
	onDelete: () => void
}

export function LayerContextMenu({
	layer,
	x,
	y,
	containerWidth,
	containerHeight,
	multiCount,
	docPixelArtMode = false,
	smartLinkedCount = 0,
	canMergeDown,
	alignPairLabel,
	copyMapsLabel,
	hasCopiedStyle,
	hasCopiedLayers,
	onClose,
	onOpenLayerStyle,
	onOpenLayerStyleKind,
	onCopyLayerStyle,
	onPasteLayerStyle,
	onToggleLayerFxEnabled,
	onClearLayerStyle,
	onRename,
	onSolo,
	onDuplicate,
	onCopy,
	onCut,
	onPaste,
	onGroup,
	onQuickConvert,
	onOpenConvertDialog,
	onWrapSmartContainer,
	onEnterSmartContainer,
	onUnpackSmartContainer,
	onMakeSmartIndependent,
	onTogglePixelSampling,
	onBakeScale,
	onToggleLock,
	onMerge,
	onCenter,
	onFlipH,
	onFlipV,
	onRotate90,
	onAutoAlign,
	onToggleClip,
	onToggleAlphaLock,
	onToggleAiGuide,
	onCopyMaps,
	onAddMaskReveal,
	onAddMaskHide,
	onToggleMaskDisabled,
	onInvertMask,
	onFillMaskWhite,
	onFillMaskBlack,
	onLoadMaskSelection,
	onApplyMask,
	onClearMask,
	onAddVectorMaskCircle,
	onAddVectorMaskRounded,
	onEditVectorMask,
	onToggleVectorMaskDisabled,
	onInvertVectorMask,
	onRemoveVectorMask,
	onSetColorTag,
	onStampVisible,
	onFlattenVisible,
	onCaptureRef,
	onDefinePattern,
	onExportLayerInStudio,
	onQuickExport,
	onExtractAdjustment,
	onDelete
}: LayerContextMenuProps) {
	const tr = useTr()
	const t = useT()
	const menuRef = useRef<HTMLDivElement>(null)
	const subRef = useRef<HTMLDivElement>(null)
	const closeSubTimerRef = useRef<number | null>(null)
	const vw = typeof window !== 'undefined' ? window.innerWidth : containerWidth
	const vh = typeof window !== 'undefined' ? window.innerHeight : containerHeight
	const [pos, setPos] = useState(() => clampContextMenuPos(x, y, 240, 360, vw, vh))
	const [openSub, setOpenSub] = useState<{
		id: Exclude<SubmenuId, null>
		anchorTop: number
	} | null>(null)
	const [subPos, setSubPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 })

	useLayoutEffect(() => {
		const el = menuRef.current
		if (!el) return
		setPos(
			clampContextMenuPos(
				x,
				y,
				el.offsetWidth || 240,
				el.offsetHeight || 360,
				window.innerWidth,
				window.innerHeight
			)
		)
	}, [x, y, containerWidth, containerHeight])

	useLayoutEffect(() => {
		if (!openSub || !menuRef.current) return
		const menuRect = menuRef.current.getBoundingClientRect()
		const subW = subRef.current?.offsetWidth || 196
		const subH = subRef.current?.offsetHeight || 180
		const pad = 8
		const fitsRight = menuRect.right + 4 + subW <= window.innerWidth - pad
		const sx = fitsRight ? menuRect.right + 4 : Math.max(pad, menuRect.left - subW - 4)
		const sy = Math.max(pad, Math.min(openSub.anchorTop - 4, window.innerHeight - subH - pad))
		setSubPos({ x: Math.round(sx), y: Math.round(sy) })
	}, [openSub, pos.x, pos.y])

	useEffect(() => {
		const handlePointerDown = (e: PointerEvent) => {
			const target = e.target as Node
			if (menuRef.current?.contains(target) || subRef.current?.contains(target)) return
			onClose()
		}
		const handleKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.stopPropagation()
				if (openSub) setOpenSub(null)
				else onClose()
			}
		}
		window.addEventListener('pointerdown', handlePointerDown, true)
		window.addEventListener('keydown', handleKeyDown, true)
		return () => {
			window.removeEventListener('pointerdown', handlePointerDown, true)
			window.removeEventListener('keydown', handleKeyDown, true)
			if (closeSubTimerRef.current !== null) window.clearTimeout(closeSubTimerRef.current)
		}
	}, [onClose, openSub])

	const cancelCloseSub = () => {
		if (closeSubTimerRef.current !== null) {
			window.clearTimeout(closeSubTimerRef.current)
			closeSubTimerRef.current = null
		}
	}

	const scheduleCloseSub = () => {
		cancelCloseSub()
		closeSubTimerRef.current = window.setTimeout(() => {
			setOpenSub(null)
		}, 120)
	}

	const triggerSub = (id: Exclude<SubmenuId, null>, el: HTMLElement) => {
		cancelCloseSub()
		const rect = el.getBoundingClientRect()
		setOpenSub({ id, anchorTop: rect.top })
	}

	const multiSuffix = multiCount > 1 ? ` (${multiCount})` : ''
	const typeInfo = getLayerTypeInfo(layer)
	const isAdjustment = layer.kind === 'adjustment'
	const fxItems = getLayerFxItems(layer.effects)
	const fxMasterOn = isLayerFxMasterEnabled(layer.effects)
	const fxActiveCount = countActiveLayerFx(layer.effects)
	const hasAnyStyle =
		fxItems.length > 0 ||
		(layer.effects?.blurRadius ?? 0) > 0.05 ||
		(layer.fillOpacity ?? 1) < 0.999
	const canExtractAdjustment = !isAdjustment && hasAnyNonDefaultAdjustments(layer.adjustments)
	const isCrisp =
		layer.pixelSampling === 'nearest' ||
		(layer.pixelSampling !== 'smooth' && Boolean(layer.pixelSpec))
	const scaleInfo = computeLayerScaleInfo(layer, docPixelArtMode)

	// Single zero-dialog inline conversion chip (keeps Convert Layer… unified while preserving 1-click speed)
	const inlineConvert: { target: LayerConvertTarget; label: string; title: string } | null =
		(() => {
			if (isAdjustment) return null
			if (typeInfo.subtype === 'shape') {
				return {
					target: 'vector',
					label: '→ Path',
					title: 'Convert primitive to editable Bézier path ($0)'
				}
			}
			if (typeInfo.subtype === 'procedural' || typeInfo.subtype === 'svg') {
				return { target: 'vector', label: '→ Paths', title: 'Extract editable Bézier paths ($0)' }
			}
			if (typeInfo.subtype !== 'raster') {
				return { target: 'raster', label: 'Rasterize', title: 'Rasterize layer in place ($0)' }
			}
			return null
		})()

	const canQuickExport =
		!isAdjustment &&
		Boolean(
			layer.srcDataUrl ||
			layer.svgMarkup ||
			layer.proceduralSpec ||
			layer.kind === 'text' ||
			layer.gradientSpec
		)

	const pillClass = (active: boolean) =>
		`flex h-6 flex-1 items-center justify-center gap-1 rounded border px-1 text-[10px] transition-colors ${
			active
				? 'bg-accent-soft border-transparent text-accent font-medium'
				: 'border-border-subtle bg-well/70 hover:bg-hover text-ink-muted hover:text-ink'
		}`

	const menuNode = (
		<>
			<div
				ref={menuRef}
				role="menu"
				style={{ left: pos.x, top: pos.y }}
				className="floating-panel fixed z-[80] max-h-[calc(100dvh-16px)] w-[248px] overflow-y-auto p-1 text-xs shadow-xl"
			>
				{/* Row 1: Inline Layer Traits Strip (custom duotone icons + tooltips) */}
				<div
					className="flex items-center gap-1 px-1 py-0.5"
					role="group"
					aria-label={tr('Layer traits')}
				>
					<button
						type="button"
						role="menuitemcheckbox"
						aria-checked={Boolean(layer.clippedToBelow)}
						title={`${layer.clippedToBelow ? t('unclipLayer') : t('clipToBelow')} (Alt)`}
						onClick={onToggleClip}
						className={pillClass(Boolean(layer.clippedToBelow))}
					>
						<LayerActionIcon
							name="clip"
							active={Boolean(layer.clippedToBelow)}
							className="h-3.5 w-3.5"
						/>
						<span>{tr('Clip')}</span>
					</button>
					{!isAdjustment && (
						<button
							type="button"
							role="menuitemcheckbox"
							aria-checked={Boolean(layer.alphaLock)}
							title={t('alphaLock')}
							aria-label={t('alphaLock')}
							onClick={onToggleAlphaLock}
							className={pillClass(Boolean(layer.alphaLock))}
						>
							<LayerActionIcon
								name="alpha-lock"
								active={Boolean(layer.alphaLock)}
								className="h-3.5 w-3.5"
							/>
						</button>
					)}
					<button
						type="button"
						role="menuitemcheckbox"
						aria-checked={Boolean(layer.isAiGuide)}
						title={t('toggleAiGuide')}
						onClick={onToggleAiGuide}
						className={pillClass(Boolean(layer.isAiGuide))}
					>
						<LayerActionIcon
							name="guide"
							active={Boolean(layer.isAiGuide)}
							className="h-3.5 w-3.5"
						/>
						<span>{tr('Guide')}</span>
					</button>
					{!isAdjustment && (
						<button
							type="button"
							role="menuitemcheckbox"
							aria-checked={isCrisp}
							title={tr('Pixel-Crisp nearest-neighbor sampling')}
							onClick={onTogglePixelSampling}
							className={pillClass(isCrisp)}
						>
							<LayerActionIcon name="crisp" active={isCrisp} className="h-3.5 w-3.5" />
							<span>{tr('Crisp')}</span>
						</button>
					)}
					<button
						type="button"
						role="menuitemcheckbox"
						aria-checked={Boolean(layer.locked)}
						title={layer.locked ? tr('Unlock Layer') : tr('Lock Layer')}
						aria-label={layer.locked ? tr('Unlock Layer') : tr('Lock Layer')}
						onClick={onToggleLock}
						className={`flex h-6 w-6 shrink-0 items-center justify-center rounded border transition-colors ${
							layer.locked
								? 'bg-accent-soft text-accent border-transparent'
								: 'border-border-subtle bg-well/70 hover:bg-hover text-ink-muted hover:text-ink'
						}`}
					>
						<LayerActionIcon
							name={layer.locked ? 'lock' : 'unlock'}
							active={Boolean(layer.locked)}
							className="h-3.5 w-3.5"
						/>
					</button>
				</div>

				{/* Row 2: Unified Convert Layer… + Smart Container actions */}
				{!isAdjustment && (
					<div className="mt-0.5 space-y-0.5 px-0.5">
						<div className="flex items-center gap-1">
							<button
								type="button"
								role="menuitem"
								disabled={layer.locked}
								onClick={onOpenConvertDialog}
								className="hover:bg-hover flex min-w-0 flex-1 items-center justify-between gap-1 rounded px-1.5 py-1 text-left font-medium disabled:opacity-40"
							>
								<span className="flex min-w-0 items-center gap-1.5">
									<LayerActionIcon name="convert" className="h-3.5 w-3.5 shrink-0" />
									<span className="text-accent truncate">{tr('Convert Layer…')}</span>
								</span>
								<span className="bg-well border-border-subtle text-ink-muted shrink-0 rounded border px-1 font-mono text-[9px] uppercase">
									{typeInfo.shortBadge}
								</span>
							</button>
							{inlineConvert && (
								<button
									type="button"
									role="menuitem"
									disabled={layer.locked}
									title={inlineConvert.title}
									onClick={() => onQuickConvert(inlineConvert.target)}
									className="border-border-subtle bg-well hover:bg-hover h-6 shrink-0 rounded border px-1.5 text-[10px] disabled:opacity-40"
								>
									{inlineConvert.label}
								</button>
							)}
						</div>

						{scaleInfo.canBake && (
							<button
								type="button"
								role="menuitem"
								disabled={layer.locked}
								onClick={onBakeScale}
								className="hover:bg-hover flex w-full items-center justify-between gap-1 rounded px-1.5 py-1 text-left disabled:opacity-40"
							>
								<span className="truncate">
									{tr('Bake Scale · ×')}
									{scaleInfo.maxScale.toFixed(1)}
								</span>
								<span className="text-ink-faint shrink-0 font-mono text-[9.5px]">
									{scaleInfo.targetW}×{scaleInfo.targetH}
								</span>
							</button>
						)}

						{layer.kind === 'smart' ? (
							<div className="flex items-center gap-1">
								<button
									type="button"
									role="menuitem"
									onClick={onEnterSmartContainer}
									className="bg-accent-soft text-accent hover:bg-accent/20 flex h-6 flex-1 items-center justify-center gap-1 rounded border border-transparent px-1.5 text-[10px] font-medium"
								>
									<Box className="h-3 w-3 shrink-0" aria-hidden="true" />
									<span>{tr('Edit Contents')}</span>
								</button>
								{smartLinkedCount > 1 && (
									<button
										type="button"
										role="menuitem"
										title={tr('Unlink this instance into an independent Smart Container')}
										onClick={onMakeSmartIndependent}
										className="border-border-subtle bg-well hover:bg-hover flex h-6 items-center gap-1 rounded border px-1.5 text-[10px]"
									>
										<Unlink2 className="h-3 w-3 shrink-0" aria-hidden="true" />
										<span>{tr('Unlink')}</span>
									</button>
								)}
								<button
									type="button"
									role="menuitem"
									title={tr('Expand Smart Container layers back into this document')}
									onClick={onUnpackSmartContainer}
									className="border-border-subtle bg-well hover:bg-hover flex h-6 items-center gap-1 rounded border px-1.5 text-[10px]"
								>
									<FolderOutput className="h-3 w-3 shrink-0" aria-hidden="true" />
									<span>{tr('Unpack')}</span>
								</button>
							</div>
						) : (
							<button
								type="button"
								role="menuitem"
								disabled={layer.locked}
								onClick={onWrapSmartContainer}
								className="hover:bg-hover flex w-full items-center justify-between gap-1 rounded px-1.5 py-1 text-left disabled:opacity-40"
							>
								<span className="flex items-center gap-1.5">
									<Box className="text-accent h-3.5 w-3.5 shrink-0" aria-hidden="true" />
									<span>
										{tr('Convert to Smart Container')}
										{multiSuffix}
									</span>
								</span>
							</button>
						)}
					</div>
				)}

				<div className="border-border-subtle my-1 border-t" />

				{/* Section 2: Core Organize */}
				<button
					type="button"
					role="menuitem"
					onMouseEnter={scheduleCloseSub}
					onClick={onRename}
					className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
				>
					<span className="flex items-center gap-2">
						<LayerActionIcon name="rename" className="text-ink-muted h-3.5 w-3.5 shrink-0" />
						<span>{tr('Rename')}</span>
					</span>
					<span className="text-ink-faint text-[10px]">{tr('Dbl-click')}</span>
				</button>
				<button
					type="button"
					role="menuitem"
					onMouseEnter={scheduleCloseSub}
					onClick={onDuplicate}
					className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
				>
					<span className="flex items-center gap-2">
						<LayerActionIcon name="duplicate" className="text-ink-muted h-3.5 w-3.5 shrink-0" />
						<span>
							{t('duplicate')}
							{multiSuffix}
						</span>
					</span>
					<span className="text-ink-faint font-mono text-[10px]">{formatShortcut('Ctrl+J')}</span>
				</button>
				<button
					type="button"
					role="menuitem"
					onMouseEnter={scheduleCloseSub}
					onClick={onCopy}
					className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
				>
					<span className="flex items-center gap-2">
						<Copy className="text-ink-muted h-3.5 w-3.5 shrink-0" aria-hidden="true" />
						<span>
							{t('copyLayer')}
							{multiSuffix}
						</span>
					</span>
					<span className="text-ink-faint font-mono text-[10px]">{formatShortcut('Ctrl+C')}</span>
				</button>
				<button
					type="button"
					role="menuitem"
					onMouseEnter={scheduleCloseSub}
					onClick={onCut}
					className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
				>
					<span className="flex items-center gap-2">
						<Scissors className="text-ink-muted h-3.5 w-3.5 shrink-0" aria-hidden="true" />
						<span>
							{t('cutLayer')}
							{multiSuffix}
						</span>
					</span>
					<span className="text-ink-faint font-mono text-[10px]">{formatShortcut('Ctrl+X')}</span>
				</button>
				<button
					type="button"
					role="menuitem"
					disabled={!hasCopiedLayers}
					onMouseEnter={scheduleCloseSub}
					onClick={onPaste}
					className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left disabled:opacity-40"
				>
					<span className="flex items-center gap-2">
						<ClipboardPaste className="text-ink-muted h-3.5 w-3.5 shrink-0" aria-hidden="true" />
						<span>{t('pasteLayer')}</span>
					</span>
					<span className="text-ink-faint font-mono text-[10px]">{formatShortcut('Ctrl+V')}</span>
				</button>
				<button
					type="button"
					role="menuitem"
					onMouseEnter={scheduleCloseSub}
					onClick={onGroup}
					className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
				>
					<span className="flex items-center gap-2">
						<LayerActionIcon name="group" className="text-ink-muted h-3.5 w-3.5 shrink-0" />
						<span>{t('groupSelected')}</span>
					</span>
					<span className="text-ink-faint font-mono text-[10px]">{formatShortcut('Ctrl+G')}</span>
				</button>
				<button
					type="button"
					role="menuitem"
					onMouseEnter={scheduleCloseSub}
					onClick={onSolo}
					className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
				>
					<span className="flex items-center gap-2">
						<LayerActionIcon name="solo" className="text-ink-muted h-3.5 w-3.5 shrink-0" />
						<span>{t('soloLayer')}</span>
					</span>
					<span className="text-ink-faint text-[10px]">{formatShortcut('Alt+👁')}</span>
				</button>

				{/* Inline Transform Strip (crisp custom duotone icons) */}
				{!isAdjustment && (
					<div
						className="mt-1 flex items-center gap-1 px-1 py-0.5"
						role="group"
						aria-label={tr('Quick transform')}
						onMouseEnter={scheduleCloseSub}
					>
						<button
							type="button"
							role="menuitem"
							title={`${t('centerLayer')}${multiSuffix}`}
							aria-label={t('centerLayer')}
							onClick={onCenter}
							className={pillClass(false)}
						>
							<LayerActionIcon name="center" className="h-3.5 w-3.5" />
						</button>
						<button
							type="button"
							role="menuitem"
							title={t('flipH')}
							aria-label={t('flipH')}
							onClick={onFlipH}
							className={pillClass(false)}
						>
							<LayerActionIcon name="flip-h" className="h-3.5 w-3.5" />
						</button>
						<button
							type="button"
							role="menuitem"
							title={t('flipV')}
							aria-label={t('flipV')}
							onClick={onFlipV}
							className={pillClass(false)}
						>
							<LayerActionIcon name="flip-v" className="h-3.5 w-3.5" />
						</button>
						<button
							type="button"
							role="menuitem"
							title={tr('Rotate 90° clockwise')}
							aria-label={tr('Rotate 90° clockwise')}
							onClick={onRotate90}
							className={pillClass(false)}
						>
							<LayerActionIcon name="rotate-90" className="h-3.5 w-3.5" />
						</button>
						{alignPairLabel && (
							<button
								type="button"
								role="menuitem"
								title={alignPairLabel}
								aria-label={alignPairLabel}
								onClick={onAutoAlign}
								className={pillClass(false)}
							>
								<LayerActionIcon name="align" className="h-3.5 w-3.5" />
							</button>
						)}
					</div>
				)}

				<div className="border-border-subtle my-1 border-t" />

				{/* Section 3: Flyout Submenus (Layer Style, Layer Mask, Merge & Flatten, Export & Reuse) */}
				<button
					type="button"
					role="menuitem"
					aria-haspopup="menu"
					aria-expanded={openSub?.id === 'fx'}
					onMouseEnter={(e) => triggerSub('fx', e.currentTarget)}
					onMouseLeave={scheduleCloseSub}
					onClick={onOpenLayerStyle}
					className={`flex w-full items-center justify-between rounded px-2 py-1 text-left ${
						openSub?.id === 'fx' ? 'bg-hover' : 'hover:bg-hover'
					}`}
				>
					<span className="flex items-center gap-2">
						<span
							aria-hidden="true"
							className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded text-[9px] font-bold italic ${
								fxActiveCount > 0 ? 'bg-accent-soft text-accent' : 'text-ink-muted'
							}`}
						>
							fx
						</span>
						<span>{tr('Layer Style…')}</span>
					</span>
					<span className="flex items-center gap-1">
						{fxActiveCount > 0 && (
							<span className="font-mono-num text-accent text-[9.5px]">{fxActiveCount}</span>
						)}
						<ChevronRight className="text-ink-faint h-3.5 w-3.5" aria-hidden="true" />
					</span>
				</button>

				<button
					type="button"
					role="menuitem"
					aria-haspopup="menu"
					aria-expanded={openSub?.id === 'mask'}
					onMouseEnter={(e) => triggerSub('mask', e.currentTarget)}
					onMouseLeave={scheduleCloseSub}
					onClick={(e) => {
						if (!layer.maskDataUrl && openSub?.id !== 'mask') {
							triggerSub('mask', e.currentTarget)
						} else if (openSub?.id === 'mask') {
							setOpenSub(null)
						} else {
							triggerSub('mask', e.currentTarget)
						}
					}}
					className={`flex w-full items-center justify-between rounded px-2 py-1 text-left ${
						openSub?.id === 'mask' ? 'bg-hover' : 'hover:bg-hover'
					}`}
				>
					<span className="flex items-center gap-2">
						<LayerActionIcon
							name="mask"
							active={Boolean(layer.maskDataUrl && !layer.maskDisabled)}
							className={`h-3.5 w-3.5 shrink-0 ${
								layer.maskDataUrl && !layer.maskDisabled ? 'text-accent' : 'text-ink-muted'
							}`}
						/>
						<span>{tr('Layer Mask')}</span>
					</span>
					<ChevronRight className="text-ink-faint h-3.5 w-3.5" aria-hidden="true" />
				</button>

				<button
					type="button"
					role="menuitem"
					aria-haspopup="menu"
					aria-expanded={openSub?.id === 'merge'}
					onMouseEnter={(e) => triggerSub('merge', e.currentTarget)}
					onMouseLeave={scheduleCloseSub}
					onClick={(e) =>
						openSub?.id === 'merge' ? setOpenSub(null) : triggerSub('merge', e.currentTarget)
					}
					className={`flex w-full items-center justify-between rounded px-2 py-1 text-left ${
						openSub?.id === 'merge' ? 'bg-hover' : 'hover:bg-hover'
					}`}
				>
					<span className="flex items-center gap-2">
						<LayerActionIcon name="merge" className="text-ink-muted h-3.5 w-3.5 shrink-0" />
						<span>{tr('Merge & Flatten')}</span>
					</span>
					<ChevronRight className="text-ink-faint h-3.5 w-3.5" aria-hidden="true" />
				</button>

				{!isAdjustment && (
					<button
						type="button"
						role="menuitem"
						aria-haspopup="menu"
						aria-expanded={openSub?.id === 'reuse'}
						onMouseEnter={(e) => triggerSub('reuse', e.currentTarget)}
						onMouseLeave={scheduleCloseSub}
						onClick={(e) =>
							openSub?.id === 'reuse' ? setOpenSub(null) : triggerSub('reuse', e.currentTarget)
						}
						className={`flex w-full items-center justify-between rounded px-2 py-1 text-left ${
							openSub?.id === 'reuse' ? 'bg-hover' : 'hover:bg-hover'
						}`}
					>
						<span className="flex items-center gap-2">
							<LayerActionIcon name="export" className="text-ink-muted h-3.5 w-3.5 shrink-0" />
							<span>{tr('Export & Reuse')}</span>
						</span>
						<ChevronRight className="text-ink-faint h-3.5 w-3.5" aria-hidden="true" />
					</button>
				)}

				{/* Slim Color Tag Row */}
				<div
					className="flex items-center justify-between px-2 py-1"
					onMouseEnter={scheduleCloseSub}
				>
					<span className="text-ink-muted text-[10px]">{t('colorTag')}</span>
					<div className="flex items-center gap-1">
						{(['none', 'copper', 'amber', 'sage', 'slate', 'crimson'] as const).map((tag) => (
							<button
								key={tag}
								type="button"
								title={tag}
								onClick={() => onSetColorTag(tag)}
								style={{
									backgroundColor: tag === 'none' ? 'transparent' : TAG_SWATCH_HEX[tag]
								}}
								className={`h-3 w-3 rounded-full border ${
									(layer.colorTag ?? 'none') === tag
										? 'border-ink scale-110'
										: 'border-border-strong'
								}`}
							/>
						))}
					</div>
				</div>

				<div className="border-border-subtle my-1 border-t" />

				{/* Danger */}
				<button
					type="button"
					role="menuitem"
					onMouseEnter={scheduleCloseSub}
					onClick={onDelete}
					className="hover:bg-hover text-danger flex w-full items-center justify-between rounded px-2 py-1 text-left"
				>
					<span className="flex items-center gap-2">
						<LayerActionIcon name="delete" className="h-3.5 w-3.5 shrink-0" />
						<span>
							{t('delete')}
							{multiSuffix}
						</span>
					</span>
					<span className="font-mono text-[10px] opacity-70">{tr('Del')}</span>
				</button>
			</div>

			{/* Auto-flipping Viewport-Clamped Flyout Submenu */}
			{openSub && (
				<div
					ref={subRef}
					role="menu"
					style={{ left: subPos.x, top: subPos.y }}
					onMouseEnter={cancelCloseSub}
					onMouseLeave={scheduleCloseSub}
					className="floating-panel fixed z-[81] w-52 p-1 text-xs shadow-xl"
				>
					{openSub.id === 'fx' && (
						<>
							<button
								type="button"
								role="menuitem"
								onClick={onOpenLayerStyle}
								className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left font-medium"
							>
								<span>{tr('Blending Options…')}</span>
								<span className="text-ink-faint text-[9.5px] italic">fx</span>
							</button>
							<div className="border-border-subtle my-1 border-t" />
							{FX_CATALOG.filter((e) => !e.modern).map((entry) => {
								const active = fxItems.some((i) => i.kind === entry.kind && i.enabled)
								return (
									<button
										key={entry.kind}
										type="button"
										role="menuitem"
										onClick={() => onOpenLayerStyleKind(entry.kind)}
										className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
									>
										<span>{entry.label}</span>
										{active && (
											<span
												aria-hidden="true"
												className="bg-accent h-1.5 w-1.5 shrink-0 rounded-full"
											/>
										)}
									</button>
								)
							})}
							<div className="border-border-subtle my-1 border-t" />
							<div className="text-ink-faint px-2 py-0.5 text-[9.5px] font-semibold uppercase">
								{tr('Modern & 3D')}
							</div>
							{FX_CATALOG.filter((e) => e.modern).map((entry) => {
								const active = fxItems.some((i) => i.kind === entry.kind && i.enabled)
								return (
									<button
										key={entry.kind}
										type="button"
										role="menuitem"
										onClick={() => onOpenLayerStyleKind(entry.kind)}
										className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
									>
										<span>{entry.label}</span>
										{active && (
											<span
												aria-hidden="true"
												className="bg-accent h-1.5 w-1.5 shrink-0 rounded-full"
											/>
										)}
									</button>
								)
							})}
							<div className="border-border-subtle my-1 border-t" />
							<button
								type="button"
								role="menuitem"
								disabled={!hasAnyStyle}
								onClick={onCopyLayerStyle}
								className="hover:bg-hover block w-full rounded px-2 py-1 text-left disabled:opacity-40"
							>
								{tr('Copy Layer Style')}
							</button>
							<button
								type="button"
								role="menuitem"
								disabled={!hasCopiedStyle}
								onClick={onPasteLayerStyle}
								className="hover:bg-hover block w-full rounded px-2 py-1 text-left disabled:opacity-40"
							>
								{tr('Paste Layer Style')}
								{multiSuffix}
							</button>
							{fxItems.length > 0 && (
								<button
									type="button"
									role="menuitem"
									onClick={onToggleLayerFxEnabled}
									className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
								>
									{fxMasterOn ? tr('Hide All Effects') : tr('Show All Effects')}
								</button>
							)}
							<button
								type="button"
								role="menuitem"
								disabled={!hasAnyStyle && multiCount <= 1}
								onClick={onClearLayerStyle}
								className="hover:bg-hover text-danger block w-full rounded px-2 py-1 text-left disabled:opacity-40"
							>
								{tr('Clear Layer Style')}
								{multiSuffix}
							</button>
						</>
					)}

					{openSub.id === 'mask' && (
						<>
							{!layer.maskDataUrl ? (
								<>
									<button
										type="button"
										role="menuitem"
										onClick={onAddMaskReveal}
										className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
									>
										{t('addLayerMask')}
									</button>
									<button
										type="button"
										role="menuitem"
										onClick={onAddMaskHide}
										className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
									>
										<span>{t('addMaskHideAll')}</span>
										<span className="text-ink-faint text-[10px]">{tr('Alt')}</span>
									</button>
								</>
							) : (
								<>
									<button
										type="button"
										role="menuitem"
										onClick={onToggleMaskDisabled}
										className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
									>
										<span>{layer.maskDisabled ? t('enableMask') : t('disableMask')}</span>
										<span className="text-ink-faint text-[10px]">{tr('Shift')}</span>
									</button>
									<button
										type="button"
										role="menuitem"
										onClick={onInvertMask}
										className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
									>
										<span>{t('invertMask')}</span>
										<span className="text-ink-faint font-mono text-[10px]">
											{formatShortcut('Ctrl+I')}
										</span>
									</button>
									<button
										type="button"
										role="menuitem"
										onClick={onLoadMaskSelection}
										className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
									>
										<span>{t('loadMaskSelection')}</span>
										<span className="text-ink-faint text-[10px]">{tr('Ctrl')}</span>
									</button>
									<div className="border-border-subtle my-1 border-t" />
									<button
										type="button"
										role="menuitem"
										onClick={onFillMaskWhite}
										className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
									>
										{t('maskRevealAll')}
									</button>
									<button
										type="button"
										role="menuitem"
										onClick={onFillMaskBlack}
										className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
									>
										{t('maskHideAll')}
									</button>
									{layer.maskMode === 'opacity' && !layer.maskDisabled && (
										<button
											type="button"
											role="menuitem"
											onClick={onApplyMask}
											className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
										>
											{t('applyMask')}
										</button>
									)}
									<div className="border-border-subtle my-1 border-t" />
									<button
										type="button"
										role="menuitem"
										onClick={onClearMask}
										className="hover:bg-hover text-danger block w-full rounded px-2 py-1 text-left"
									>
										{t('deleteMask')}
									</button>
								</>
							)}
							<div className="border-border-subtle my-1 border-t" />
							<div className="text-ink-faint px-2 py-0.5 text-[9.5px] font-semibold uppercase">
								{tr('Vector Mask')}
							</div>
							{!layer.vectorMask ? (
								<>
									<button
										type="button"
										role="menuitem"
										onClick={onAddVectorMaskCircle}
										className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
									>
										{tr('Add Vector Mask (Circle)')}
									</button>
									<button
										type="button"
										role="menuitem"
										onClick={onAddVectorMaskRounded}
										className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
									>
										{tr('Add Vector Mask (Rounded Rect)')}
									</button>
								</>
							) : (
								<>
									<button
										type="button"
										role="menuitem"
										onClick={onEditVectorMask}
										className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
									>
										<span>{tr('Edit Vector Mask')}</span>
										<span className="text-ink-faint font-mono text-[10px]">A</span>
									</button>
									<button
										type="button"
										role="menuitem"
										onClick={onToggleVectorMaskDisabled}
										className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
									>
										{layer.vectorMaskDisabled
											? tr('Enable Vector Mask')
											: tr('Disable Vector Mask')}
									</button>
									<button
										type="button"
										role="menuitem"
										onClick={onInvertVectorMask}
										className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
									>
										{tr('Invert Vector Mask')}
									</button>
									<button
										type="button"
										role="menuitem"
										onClick={onRemoveVectorMask}
										className="hover:bg-hover text-danger block w-full rounded px-2 py-1 text-left"
									>
										{tr('Remove Vector Mask')}
									</button>
								</>
							)}
						</>
					)}

					{openSub.id === 'merge' && (
						<>
							{(multiCount > 1 || canMergeDown) && (
								<button
									type="button"
									role="menuitem"
									onClick={onMerge}
									className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
								>
									<span>
										{multiCount > 1 ? `Merge Selected (${multiCount})` : tr('Merge Down')}
									</span>
									<span className="text-ink-faint font-mono text-[10px]">
										{formatShortcut('Ctrl+E')}
									</span>
								</button>
							)}
							<button
								type="button"
								role="menuitem"
								onClick={onStampVisible}
								className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
							>
								{t('stampVisible')}
							</button>
							<button
								type="button"
								role="menuitem"
								onClick={onFlattenVisible}
								className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
							>
								{t('flattenVisible')}
							</button>
						</>
					)}

					{openSub.id === 'reuse' && (
						<>
							{canExtractAdjustment && (
								<>
									<button
										type="button"
										role="menuitem"
										onClick={onExtractAdjustment}
										className="hover:bg-hover text-accent block w-full rounded px-2 py-1 text-left font-medium"
									>
										{tr('Extract to Adjustment Layer')}
									</button>
									<div className="border-border-subtle my-1 border-t" />
								</>
							)}
							{!isAdjustment && (
								<button
									type="button"
									role="menuitem"
									onClick={onExportLayerInStudio}
									className="hover:bg-hover text-accent-ink block w-full rounded px-2 py-1 text-left font-medium"
								>
									{t('exportLayerInStudio')}
								</button>
							)}
							{canQuickExport && (
								<button
									type="button"
									role="menuitem"
									onClick={onQuickExport}
									className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
								>
									{t('quickExportLayer')}
								</button>
							)}
							{layer.srcDataUrl && (
								<button
									type="button"
									role="menuitem"
									onClick={onCaptureRef}
									className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
								>
									{t('captureRef')}
								</button>
							)}
							<button
								type="button"
								role="menuitem"
								onClick={onDefinePattern}
								className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
							>
								{t('definePatternFromLayer')}
							</button>
							{copyMapsLabel && (
								<>
									<div className="border-border-subtle my-1 border-t" />
									<button
										type="button"
										role="menuitem"
										onClick={onCopyMaps}
										className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
									>
										{copyMapsLabel}
									</button>
								</>
							)}
						</>
					)}
				</div>
			)}
		</>
	)

	return typeof document !== 'undefined' ? createPortal(menuNode, document.body) : menuNode
}
