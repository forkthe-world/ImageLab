// Contextual Floating Selection Pill
// ----------------------------------
// Description: Static quick-action pill positioned beneath a single selected layer
// (Explode, Cutout, Normals, Flip, Clip, Auto-Align, Center, Duplicate).

import { X } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { useT, useTr } from '../../../lib/i18n'
import type { Layer, StudioDocument } from '../../../lib/types'
import { useSpriteWorldStore } from '../../../store/spriteWorldStore'
import { useStudioStore } from '../../../store/studioStore'
import { getLayerGeometry, RULER_PX, type ViewportCam } from './viewportGeometry'

export interface SelectionFloatingPillProps {
	activeDoc: StudioDocument
	selectedLayer: Layer
	cam: ViewportCam
	containerWidth: number
	containerHeight: number
}

export function SelectionFloatingPill({
	activeDoc,
	selectedLayer,
	cam,
	containerWidth,
	containerHeight
}: SelectionFloatingPillProps) {
	const tr = useTr()
	const t = useT()
	const settings = useStudioStore((s) => s.settings)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)
	const flipLayer = useStudioStore((s) => s.flipLayer)
	const toggleLayerClip = useStudioStore((s) => s.toggleLayerClip)
	const autoAlignLayerToReference = useStudioStore((s) => s.autoAlignLayerToReference)
	const centerLayer = useStudioStore((s) => s.centerLayer)
	const duplicateLayer = useStudioStore((s) => s.duplicateLayer)
	const convertLayerShapeToPath = useStudioStore((s) => s.convertLayerShapeToPath)
	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const setFloatingSelectionPillVisible = useStudioStore((s) => s.setFloatingSelectionPillVisible)
	const sendStudioLayerToForge = useSpriteWorldStore((s) => s.sendStudioLayerToForge)

	const pillRef = useRef<HTMLDivElement>(null)
	const [pillWidth, setPillWidth] = useState(320)

	useLayoutEffect(() => {
		const el = pillRef.current
		if (!el) return
		const measure = () => {
			const w = el.offsetWidth
			if (w > 0) setPillWidth(w)
		}
		measure()
		const ro = new ResizeObserver(measure)
		ro.observe(el)
		return () => ro.disconnect()
	}, [selectedLayer.id, selectedLayer.kind])

	const { w: lw, h: lh, cx, cy } = getLayerGeometry(selectedLayer)
	if (lw * cam.zoom < 24 || lh * cam.zoom < 16) return null

	const padX = 12
	const halfW = Math.min(Math.ceil(pillWidth / 2) + padX, Math.max(padX, containerWidth / 2))
	const screenX = Math.max(halfW, Math.min(containerWidth - halfW, cam.panX + cx * cam.zoom))
	const rawBottomY = cam.panY + (cy + lh * 0.5) * cam.zoom + 12
	const screenY = Math.max(RULER_PX + 10, Math.min(containerHeight - 86, rawBottomY))
	const selIdx = activeDoc.layers.findIndex((l) => l.id === selectedLayer.id)
	const lowerRaster =
		selectedLayer.srcDataUrl && selIdx > 0
			? [...activeDoc.layers.slice(0, selIdx)].reverse().find((l) => Boolean(l.srcDataUrl))
			: undefined

	return (
		<div
			ref={pillRef}
			style={{ left: screenX, top: screenY }}
			className="ds-glass-hud absolute z-10 flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-1 overflow-x-auto px-1.5 py-1 text-[10px] whitespace-nowrap"
		>
			{selectedLayer.kind === 'raster' &&
			!(selectedLayer.frameSpec?.emptyPlaceholder && !selectedLayer.srcDataUrl) ? (
				<>
					<button
						type="button"
						onClick={() =>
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
						}
						className="hover:bg-hover rounded px-1.5 py-0.5 font-medium"
					>
						{t('explodeShort')}
					</button>
					<button
						type="button"
						onClick={() =>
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
						}
						className="hover:bg-hover rounded px-1.5 py-0.5 font-medium"
					>
						{t('cutoutShort')}
					</button>
					<button
						type="button"
						onClick={() =>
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
						}
						className="hover:bg-hover rounded px-1.5 py-0.5"
					>
						{t('channelNormals')}
					</button>
					<button
						type="button"
						onClick={() => flipLayer(selectedLayer.id, 'h')}
						className="hover:bg-hover rounded px-1.5 py-0.5"
					>
						{t('flipH')}
					</button>
					{selectedLayer.srcDataUrl && (
						<button
							type="button"
							title={tr('Send this layer to Sprite Forge (auto-syncs as Anchor)')}
							onClick={() => void sendStudioLayerToForge(selectedLayer.id)}
							className="text-accent-ink hover:bg-accent-soft rounded px-1.5 py-0.5 font-medium"
						>
							{tr('→ Forge')}
						</button>
					)}
					{selIdx > 0 && (
						<button
							type="button"
							onClick={() => toggleLayerClip(selectedLayer.id)}
							className={`rounded px-1.5 py-0.5 ${
								selectedLayer.clippedToBelow
									? 'bg-accent-soft text-accent font-medium'
									: 'hover:bg-hover'
							}`}
						>
							{selectedLayer.clippedToBelow ? tr('↳ Clip') : tr('Clip')}
						</button>
					)}
					{lowerRaster && (
						<button
							type="button"
							onClick={() => void autoAlignLayerToReference(selectedLayer.id, lowerRaster.id)}
							className="hover:bg-hover rounded px-1.5 py-0.5"
						>
							{tr('Auto-Align')}
						</button>
					)}
				</>
			) : (
				<>
					{selectedLayer.kind === 'svg' && selectedLayer.shapeSpec && (
						<button
							type="button"
							onClick={() => {
								if (selectedLayer.shapeSpec?.kind !== 'path') {
									convertLayerShapeToPath(selectedLayer.id)
								}
								setActiveTool('direct-select')
							}}
							className="text-accent hover:bg-hover rounded px-1.5 py-0.5 font-medium"
						>
							{tr('Edit Nodes (A)')}
						</button>
					)}
					<button
						type="button"
						onClick={() => flipLayer(selectedLayer.id, 'h')}
						className="hover:bg-hover rounded px-1.5 py-0.5"
					>
						{t('flipH')}
					</button>
					{selectedLayer.srcDataUrl && (
						<button
							type="button"
							title={tr('Send this layer to Sprite Forge (auto-syncs as Anchor)')}
							onClick={() => void sendStudioLayerToForge(selectedLayer.id)}
							className="text-accent-ink hover:bg-accent-soft rounded px-1.5 py-0.5 font-medium"
						>
							{tr('→ Forge')}
						</button>
					)}
					<button
						type="button"
						onClick={() => centerLayer(selectedLayer.id)}
						className="hover:bg-hover rounded px-1.5 py-0.5"
					>
						{t('centerLayer')}
					</button>
					{selIdx > 0 && (
						<button
							type="button"
							onClick={() => toggleLayerClip(selectedLayer.id)}
							className={`rounded px-1.5 py-0.5 ${
								selectedLayer.clippedToBelow
									? 'bg-accent-soft text-accent font-medium'
									: 'hover:bg-hover'
							}`}
						>
							{selectedLayer.clippedToBelow ? tr('↳ Clip') : tr('Clip')}
						</button>
					)}
					<button
						type="button"
						onClick={() => duplicateLayer(selectedLayer.id)}
						className="hover:bg-hover rounded px-1.5 py-0.5"
					>
						{t('duplicate')}
					</button>
				</>
			)}
			<button
				type="button"
				aria-label={tr('Hide floating quick bar')}
				title={tr('Hide Floating Quick Bar (re-enable in Window → View)')}
				onClick={() => setFloatingSelectionPillVisible(false)}
				className="text-ink-faint hover:bg-hover hover:text-ink ml-0.5 rounded p-0.5"
			>
				<X className="h-3 w-3" aria-hidden="true" />
			</button>
		</div>
	)
}
