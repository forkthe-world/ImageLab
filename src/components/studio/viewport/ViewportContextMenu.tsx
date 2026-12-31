// Viewport Canvas Right-Click Context Menu
// ------------------------------------------
// Description: Floating layer/canvas action menu triggered by right-clicking the viewport.

import type { RefObject } from 'react'
import { useT, useTr } from '../../../lib/i18n'
import type { Layer, StudioDocument } from '../../../lib/types'
import type { ImageLabCompositor } from '../../../lib/webgl/compositor'
import { useSpriteWorldStore } from '../../../store/spriteWorldStore'
import { useStudioStore } from '../../../store/studioStore'

export interface ViewportContextMenuProps {
	contextMenu: { x: number; y: number }
	containerWidth: number
	containerHeight: number
	activeDoc: StudioDocument
	selectedLayer: Layer | undefined
	selectedIds: string[]
	multiSelected: boolean
	compositorRef: RefObject<ImageLabCompositor | null>
	onClose: () => void
}

export function ViewportContextMenu({
	contextMenu,
	containerWidth,
	containerHeight,
	activeDoc,
	selectedLayer,
	selectedIds,
	multiSelected,
	compositorRef,
	onClose
}: ViewportContextMenuProps) {
	const tr = useTr()
	const t = useT()
	const duplicateLayer = useStudioStore((s) => s.duplicateLayer)
	const duplicateLayers = useStudioStore((s) => s.duplicateLayers)
	const centerLayer = useStudioStore((s) => s.centerLayer)
	const centerLayers = useStudioStore((s) => s.centerLayers)
	const fitLayerToCanvas = useStudioStore((s) => s.fitLayerToCanvas)
	const flipLayer = useStudioStore((s) => s.flipLayer)
	const flipLayers = useStudioStore((s) => s.flipLayers)
	const addReference = useStudioStore((s) => s.addReference)
	const clearLayerMask = useStudioStore((s) => s.clearLayerMask)
	const deleteLayer = useStudioStore((s) => s.deleteLayer)
	const deleteLayers = useStudioStore((s) => s.deleteLayers)
	const flattenVisibleLayers = useStudioStore((s) => s.flattenVisibleLayers)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)
	const settings = useStudioStore((s) => s.settings)
	const sendStudioLayerToForge = useSpriteWorldStore((s) => s.sendStudioLayerToForge)
	const clearGuides = useStudioStore((s) => s.clearGuides)
	const showToast = useStudioStore((s) => s.showToast)

	return (
		<div
			style={{
				left: Math.min(contextMenu.x, Math.max(200, containerWidth) - 185),
				top: Math.min(contextMenu.y, Math.max(260, containerHeight) - 240)
			}}
			className="floating-panel absolute z-40 w-44 p-1 text-xs"
			onMouseLeave={onClose}
		>
			{selectedLayer && (
				<>
					<button
						type="button"
						onClick={() => {
							if (multiSelected) duplicateLayers(selectedIds)
							else duplicateLayer(selectedLayer.id)
							onClose()
						}}
						className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
					>
						{multiSelected ? `${t('duplicate')} (${selectedIds.length})` : t('duplicate')}{' '}
						{tr('(Ctrl+D)')}
					</button>
					<button
						type="button"
						onClick={() => {
							if (multiSelected) centerLayers(selectedIds)
							else centerLayer(selectedLayer.id)
							onClose()
						}}
						className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
					>
						{multiSelected ? `${t('centerLayer')} (${selectedIds.length})` : t('centerLayer')}
					</button>
					<button
						type="button"
						onClick={() => {
							fitLayerToCanvas(selectedLayer.id)
							onClose()
						}}
						className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
					>
						{t('fitLayer')}
					</button>
					<button
						type="button"
						onClick={() => {
							if (multiSelected) flipLayers(selectedIds, 'h')
							else flipLayer(selectedLayer.id, 'h')
							onClose()
						}}
						className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
					>
						{t('flipH')}
					</button>
					<button
						type="button"
						onClick={() => {
							if (multiSelected) flipLayers(selectedIds, 'v')
							else flipLayer(selectedLayer.id, 'v')
							onClose()
						}}
						className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
					>
						{t('flipV')}
					</button>
					<div className="border-border-subtle my-1 border-t" />
					{selectedLayer.srcDataUrl && (
						<button
							type="button"
							onClick={() => {
								addReference({
									label: selectedLayer.name,
									role: 'subject',
									dataUrl: selectedLayer.srcDataUrl!,
									enabled: true
								})
								showToast('Captured layer as AI reference', 'success')
								onClose()
							}}
							className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
						>
							{t('captureRef')}
						</button>
					)}
					{selectedLayer.maskDataUrl && (
						<button
							type="button"
							onClick={() => {
								clearLayerMask(selectedLayer.id)
								onClose()
							}}
							className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
						>
							{t('clearMask')}
						</button>
					)}
					<button
						type="button"
						onClick={() => {
							if (multiSelected) deleteLayers(selectedIds)
							else deleteLayer(selectedLayer.id)
							onClose()
						}}
						className="hover:bg-hover text-danger block w-full rounded px-2 py-1 text-left"
					>
						{multiSelected ? `${t('delete')} (${selectedIds.length})` : t('delete')} {tr('(Del)')}
					</button>
					<div className="border-border-subtle my-1 border-t" />
				</>
			)}
			<button
				type="button"
				onClick={() => {
					const comp = compositorRef.current
					if (comp) {
						void comp.exportCanvasDataUrl(activeDoc, false).then((url) => flattenVisibleLayers(url))
					}
					onClose()
				}}
				className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
			>
				{t('flattenVisible')}
			</button>
			{selectedLayer?.srcDataUrl && (
				<>
					<button
						type="button"
						onClick={() => {
							onClose()
							void executeAiAction({
								action: 'explode',
								prompt:
									'Decompose this image into cleanly separated background and foreground layers.',
								resolution: settings.defaultResolution,
								aspectRatio: activeDoc.aspectRatio,
								transparent: true,
								effort: settings.defaultEffort,
								webSearch: false,
								continueConversation: false,
								bytePreserveMask: true,
								layerCount: 3
							})
						}}
						className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
					>
						{tr('AI:')} {t('explodeShort')}
					</button>
					<button
						type="button"
						onClick={() => {
							onClose()
							void executeAiAction({
								action: 'cutout',
								prompt: 'the main foreground subject',
								resolution: settings.defaultResolution,
								aspectRatio: activeDoc.aspectRatio,
								transparent: true,
								effort: settings.defaultEffort,
								webSearch: false,
								continueConversation: false,
								bytePreserveMask: true
							})
						}}
						className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
					>
						{tr('AI:')} {t('cutoutShort')}
					</button>
					<button
						type="button"
						onClick={() => {
							onClose()
							void executeAiAction({
								action: 'normals',
								prompt: '',
								resolution: '1K',
								aspectRatio: activeDoc.aspectRatio,
								transparent: true,
								effort: 'minimal',
								webSearch: false,
								continueConversation: false,
								bytePreserveMask: false
							})
						}}
						className="hover:bg-hover text-emerald block w-full rounded px-2 py-1 text-left"
					>
						{tr('AI: 3D Normals')}
					</button>
					<button
						type="button"
						onClick={() => {
							onClose()
							void sendStudioLayerToForge(selectedLayer.id)
						}}
						className="hover:bg-hover text-accent-ink block w-full rounded px-2 py-1 text-left font-medium"
					>
						{tr('→ Sprite Forge')}
					</button>
				</>
			)}
			{(activeDoc.guides?.length ?? 0) > 0 && (
				<button
					type="button"
					onClick={() => {
						clearGuides()
						onClose()
					}}
					className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
				>
					{t('clearGuides')} ({activeDoc.guides?.length})
				</button>
			)}
		</div>
	)
}
