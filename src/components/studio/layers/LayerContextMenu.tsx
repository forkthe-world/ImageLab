import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useT } from '../../../lib/i18n'
import type { Layer, LayerColorTag } from '../../../lib/types'
import { clampContextMenuPos, TAG_SWATCH_HEX } from './layerPanelConstants'

interface LayerContextMenuProps {
	layer: Layer
	x: number
	y: number
	containerWidth: number
	containerHeight: number
	multiCount: number
	canMergeDown: boolean
	alignPairLabel: string | null
	copyMapsLabel: string | null
	onClose: () => void
	onRename: () => void
	onSolo: () => void
	onDuplicate: () => void
	onGroup: () => void
	onRasterize: () => void
	onMerge: () => void
	onCenter: () => void
	onFlipH: () => void
	onFlipV: () => void
	onAutoAlign: () => void
	onToggleClip: () => void
	onToggleAlphaLock: () => void
	onCopyMaps: () => void
	onClearMask: () => void
	onSetColorTag: (tag: LayerColorTag) => void
	onStampVisible: () => void
	onFlattenVisible: () => void
	onCaptureRef: () => void
	onQuickExport: () => void
	onDelete: () => void
}

export function LayerContextMenu({
	layer,
	x,
	y,
	containerWidth,
	containerHeight,
	multiCount,
	canMergeDown,
	alignPairLabel,
	copyMapsLabel,
	onClose,
	onRename,
	onSolo,
	onDuplicate,
	onGroup,
	onRasterize,
	onMerge,
	onCenter,
	onFlipH,
	onFlipV,
	onAutoAlign,
	onToggleClip,
	onToggleAlphaLock,
	onCopyMaps,
	onClearMask,
	onSetColorTag,
	onStampVisible,
	onFlattenVisible,
	onCaptureRef,
	onQuickExport,
	onDelete
}: LayerContextMenuProps) {
	const t = useT()
	const menuRef = useRef<HTMLDivElement>(null)
	const [pos, setPos] = useState(() =>
		clampContextMenuPos(x, y, 204, 360, containerWidth, containerHeight)
	)

	useLayoutEffect(() => {
		const el = menuRef.current
		if (!el) return
		setPos(
			clampContextMenuPos(
				x,
				y,
				el.offsetWidth || 204,
				el.offsetHeight || 360,
				containerWidth,
				containerHeight
			)
		)
	}, [x, y, containerWidth, containerHeight])

	useEffect(() => {
		const handlePointerDown = (e: PointerEvent) => {
			if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
				onClose()
			}
		}
		const handleKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.stopPropagation()
				onClose()
			}
		}
		window.addEventListener('pointerdown', handlePointerDown, true)
		window.addEventListener('keydown', handleKeyDown, true)
		return () => {
			window.removeEventListener('pointerdown', handlePointerDown, true)
			window.removeEventListener('keydown', handleKeyDown, true)
		}
	}, [onClose])

	const multiSuffix = multiCount > 1 ? ` (${multiCount})` : ''

	return (
		<div
			ref={menuRef}
			role="menu"
			style={{ left: pos.x, top: pos.y }}
			className="floating-panel absolute z-30 w-52 p-1 text-xs shadow-lg"
		>
			{/* Section 1: Organize */}
			<button
				type="button"
				role="menuitem"
				onClick={onRename}
				className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
			>
				<span>Rename</span>
				<span className="text-ink-faint text-[10px]">Dbl-click</span>
			</button>
			<button
				type="button"
				role="menuitem"
				onClick={onSolo}
				className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
			>
				<span>{t('soloLayer')}</span>
				<span className="text-ink-faint text-[10px]">Alt+👁</span>
			</button>
			<button
				type="button"
				role="menuitem"
				onClick={onDuplicate}
				className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
			>
				<span>
					{t('duplicate')}
					{multiSuffix}
				</span>
				<span className="text-ink-faint font-mono text-[10px]">Ctrl+J</span>
			</button>
			<button
				type="button"
				role="menuitem"
				onClick={onGroup}
				className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
			>
				<span>{t('groupSelected')}</span>
				<span className="text-ink-faint font-mono text-[10px]">Ctrl+G</span>
			</button>

			<div className="border-border-subtle my-1 border-t" />

			{/* Section 2: Transform */}
			<button
				type="button"
				role="menuitem"
				onClick={onCenter}
				className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
			>
				{t('centerLayer')}
				{multiSuffix}
			</button>
			<button
				type="button"
				role="menuitem"
				onClick={onFlipH}
				className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
			>
				{t('flipH')}
			</button>
			<button
				type="button"
				role="menuitem"
				onClick={onFlipV}
				className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
			>
				{t('flipV')}
			</button>
			{alignPairLabel && (
				<button
					type="button"
					role="menuitem"
					onClick={onAutoAlign}
					className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
				>
					{alignPairLabel}
				</button>
			)}

			<div className="border-border-subtle my-1 border-t" />

			{/* Section 3: Masks & 3D */}
			<button
				type="button"
				role="menuitem"
				onClick={onToggleClip}
				className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
			>
				<span>{layer.clippedToBelow ? t('unclipLayer') : t('clipToBelow')}</span>
				<span className="text-ink-faint font-mono text-[10px]">Alt</span>
			</button>
			<button
				type="button"
				role="menuitem"
				onClick={onToggleAlphaLock}
				className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
			>
				<span>{t('alphaLock')}</span>
				<span
					className={`font-mono text-[10px] ${layer.alphaLock ? 'text-accent font-semibold' : 'text-ink-faint'}`}
				>
					α
				</span>
			</button>
			{copyMapsLabel && (
				<button
					type="button"
					role="menuitem"
					onClick={onCopyMaps}
					className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
				>
					{copyMapsLabel}
				</button>
			)}
			{layer.maskDataUrl && (
				<button
					type="button"
					role="menuitem"
					onClick={onClearMask}
					className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
				>
					{t('clearMask')}
				</button>
			)}
			<div className="flex items-center justify-between px-2 py-1">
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
								(layer.colorTag ?? 'none') === tag ? 'border-ink scale-110' : 'border-border-strong'
							}`}
						/>
					))}
				</div>
			</div>

			<div className="border-border-subtle my-1 border-t" />

			{/* Section 4: Composite & Export */}
			{layer.kind !== 'raster' && (
				<button
					type="button"
					role="menuitem"
					onClick={onRasterize}
					className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
				>
					Rasterize Layer
				</button>
			)}
			{(multiCount > 1 || canMergeDown) && (
				<button
					type="button"
					role="menuitem"
					onClick={onMerge}
					className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
				>
					<span>{multiCount > 1 ? `Merge Selected (${multiCount})` : 'Merge Down'}</span>
					<span className="text-ink-faint font-mono text-[10px]">Ctrl+E</span>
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
			{layer.srcDataUrl && (
				<button
					type="button"
					role="menuitem"
					onClick={onQuickExport}
					className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
				>
					{t('quickExportLayer')}
				</button>
			)}

			<div className="border-border-subtle my-1 border-t" />

			{/* Section 5: Danger */}
			<button
				type="button"
				role="menuitem"
				onClick={onDelete}
				className="hover:bg-hover text-danger flex w-full items-center justify-between rounded px-2 py-1 text-left"
			>
				<span>
					{t('delete')}
					{multiSuffix}
				</span>
				<span className="text-ink-faint font-mono text-[10px]">Del</span>
			</button>
		</div>
	)
}
