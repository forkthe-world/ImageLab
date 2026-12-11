// Vertical ToolRail
// -----------------
// Description: Accessible vertical toolbar with roving focus, dynamic active-variant icon badges,
// and Photoshop-style right-click / long-press sub-tool flyout menus.

import { Check } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useT } from '../../lib/i18n'
import type { ToolId } from '../../lib/types'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { MarqueeShapeIcon, ToolIcon } from './StudioIcons'
import { buildToolFlyoutOptions, clampFlyoutTop, MARQUEE_SHAPES } from './toolVariants'
import { useToolbarRoving } from './useToolbarRoving'
import { stepActiveViewportZoom } from './Viewport'

export function ToolRail() {
	const t = useT()
	const railRef = useRef<HTMLDivElement>(null)
	const flyoutRef = useRef<HTMLDivElement>(null)
	const holdTimerRef = useRef<number | null>(null)
	const holdStartRef = useRef<{ x: number; y: number } | null>(null)
	const suppressClickRef = useRef(false)
	useToolbarRoving(railRef)

	const activeTool = useStudioStore((s) => s.activeTool)
	const marqueeShape = useStudioStore((s) => s.marqueeShape)
	const cropAspect = useStudioStore((s) => s.cropAspect)
	const brushPreset = useStudioStore((s) => s.brushPreset)
	const shapeKind = useStudioStore((s) => s.shapeKind)
	const selectedLightId = useStudioStore((s) => s.selectedLightId)
	const eyedropperHex = useStudioStore((s) => s.eyedropperHex)
	const wipeEnabled = useStudioStore((s) => s.wipeEnabled)
	const wipeMode = useStudioStore((s) => s.wipeMode)
	const settings = useStudioStore((s) => s.settings)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))

	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const setInspectorTab = useStudioStore((s) => s.setInspectorTab)
	const setMarqueeShape = useStudioStore((s) => s.setMarqueeShape)
	const setCropAspect = useStudioStore((s) => s.setCropAspect)
	const trimCropToVisible = useStudioStore((s) => s.trimCropToVisible)
	const setBrush = useStudioStore((s) => s.setBrush)
	const setShapeOptions = useStudioStore((s) => s.setShapeOptions)
	const updateLayer = useStudioStore((s) => s.updateLayer)
	const invertLayerMask = useStudioStore((s) => s.invertLayerMask)
	const clearDoodle = useStudioStore((s) => s.clearDoodle)
	const centerLayer = useStudioStore((s) => s.centerLayer)
	const fitLayerToCanvas = useStudioStore((s) => s.fitLayerToCanvas)
	const setCropDialogOpen = useStudioStore((s) => s.setCropDialogOpen)
	const requestFitView = useStudioStore((s) => s.requestFitView)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)
	const addTextLayer = useStudioStore((s) => s.addTextLayer)
	const updateLight = useStudioStore((s) => s.updateLight)
	const addLight = useStudioStore((s) => s.addLight)
	const setWipeMode = useStudioStore((s) => s.setWipeMode)
	const setWipeEnabled = useStudioStore((s) => s.setWipeEnabled)
	const showToast = useStudioStore((s) => s.showToast)

	const [flyout, setFlyout] = useState<{ tool: ToolId; top: number } | null>(null)

	const clearHoldTimer = () => {
		if (holdTimerRef.current !== null) {
			window.clearTimeout(holdTimerRef.current)
			holdTimerRef.current = null
		}
		holdStartRef.current = null
	}

	useEffect(() => clearHoldTimer, [])

	useEffect(() => {
		if (!flyout) return
		const onPointerDown = (e: PointerEvent) => {
			if (flyoutRef.current && !flyoutRef.current.contains(e.target as Node)) {
				setFlyout(null)
			}
		}
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.stopPropagation()
				setFlyout(null)
			}
		}
		window.addEventListener('pointerdown', onPointerDown, true)
		window.addEventListener('keydown', onKeyDown, true)
		return () => {
			window.removeEventListener('pointerdown', onPointerDown, true)
			window.removeEventListener('keydown', onKeyDown, true)
		}
	}, [flyout])

	const selectTool = (tool: ToolId) => {
		setActiveTool(tool)
		if (tool === 'text') setInspectorTab('layer')
		else if (tool === 'light') setInspectorTab('relight')
		else if (tool === 'cutout') setInspectorTab('ai')
	}

	const marqueeLabel = MARQUEE_SHAPES.find((m) => m.id === marqueeShape)?.label ?? 'Marquee'
	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const selectedLight =
		activeDoc.relight.lights.find((l) => l.id === selectedLightId) ?? activeDoc.relight.lights[0]

	const openFlyoutFor = (tool: ToolId, el: HTMLElement) => {
		const rect = el.getBoundingClientRect()
		setFlyout({ tool, top: rect.top })
	}

	const groups: Array<Array<{ id: ToolId; label: string; hotkey: string }>> = [
		[
			{ id: 'select', label: t('toolSelect'), hotkey: 'V' },
			{ id: 'marquee', label: marqueeLabel, hotkey: 'M' },
			{ id: 'crop', label: t('cropTab'), hotkey: 'C' },
			{ id: 'hand', label: t('toolHand'), hotkey: 'H' },
			{ id: 'zoom', label: t('toolZoom'), hotkey: 'Z' }
		],
		[
			{ id: 'paint', label: t('toolPaint'), hotkey: 'P' },
			{ id: 'mask-brush', label: t('toolMaskBrush'), hotkey: 'B' },
			{ id: 'mask-eraser', label: t('toolMaskEraser'), hotkey: 'E' },
			{ id: 'doodle', label: t('toolDoodle'), hotkey: 'D' },
			{ id: 'shape', label: t('toolShape'), hotkey: 'U' },
			{ id: 'cutout', label: t('toolCutout'), hotkey: 'K' }
		],
		[
			{ id: 'text', label: t('toolText'), hotkey: 'T' },
			{ id: 'light', label: t('toolLight'), hotkey: 'L' },
			{ id: 'eyedropper', label: t('toolEyedropper'), hotkey: 'I' },
			{ id: 'wipe', label: t('toolWipe'), hotkey: 'W' }
		]
	]

	const flyoutOptions = flyout
		? buildToolFlyoutOptions(flyout.tool, {
				activeTool,
				marqueeShape,
				cropAspect,
				brushPreset,
				shapeKind,
				selectedMaskMode: selectedLayer?.maskMode,
				hasMask: Boolean(selectedLayer?.maskDataUrl),
				hasSelectedLayer: Boolean(selectedLayer),
				selectedLightKind: selectedLight?.kind,
				eyedropperHex,
				wipeEnabled,
				wipeMode,
				selectTool,
				setMarqueeShape,
				setCropAspect,
				trimCropToVisible,
				setBrushPreset: (preset) => setBrush({ preset }),
				setShapeKind: (kind) => setShapeOptions({ kind }),
				setSelectedMaskMode: (mode) => {
					if (selectedLayer) updateLayer(selectedLayer.id, { maskMode: mode })
				},
				invertSelectedMask: () => {
					if (selectedLayer) invertLayerMask(selectedLayer.id)
				},
				clearDoodle,
				centerSelected: () => {
					if (selectedLayer) centerLayer(selectedLayer.id)
				},
				fitSelected: () => {
					if (selectedLayer) fitLayerToCanvas(selectedLayer.id)
				},
				openCropDialog: () => setCropDialogOpen(true),
				fitCanvas: requestFitView,
				zoomStep: (target, isAbsolute) => stepActiveViewportZoom(target, isAbsolute),
				runQuickAi: (action) => {
					void executeAiAction({
						action,
						prompt:
							action === 'explode'
								? 'Decompose this image into cleanly separated background and foreground layers.'
								: 'the main foreground subject',
						resolution: settings.defaultResolution,
						aspectRatio: activeDoc.aspectRatio,
						transparent: true,
						effort: settings.defaultEffort,
						webSearch: false,
						continueConversation: false,
						bytePreserveMask: true,
						layerCount: 3
					})
				},
				addHeadingText: () => addTextLayer('IMAGELAB'),
				setSelectedLightKind: (kind) => {
					if (selectedLight) updateLight(selectedLight.id, { kind }, true)
					else addLight()
				},
				addLight,
				applyEyedropperTo: (target) => {
					if (!eyedropperHex) return
					if (target === 'brush') {
						setBrush({ color: eyedropperHex })
						showToast(`Brush color set to ${eyedropperHex}`, 'info')
					} else if (target === 'shape') {
						setShapeOptions({ fill: eyedropperHex })
						showToast(`Shape fill set to ${eyedropperHex}`, 'info')
					} else if (typeof navigator !== 'undefined' && navigator.clipboard) {
						void navigator.clipboard.writeText(eyedropperHex)
						showToast(`Copied ${eyedropperHex}`, 'success')
					}
				},
				setWipeMode,
				toggleWipe: () => setWipeEnabled(!wipeEnabled)
			})
		: []

	const clampedTop =
		flyout && typeof window !== 'undefined'
			? clampFlyoutTop(flyout.top, flyoutOptions.length, window.innerHeight)
			: (flyout?.top ?? 80)

	return (
		<div
			ref={railRef}
			role="toolbar"
			aria-orientation="vertical"
			aria-label="Studio tools"
			{...({ focusgroup: 'toolbar wrap block' } as Record<string, string>)}
			className="bg-toolbar border-border-subtle relative flex w-11 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r py-2 select-none"
		>
			{groups.map((grp, gIdx) => (
				<div key={gIdx} className="flex flex-col items-center gap-1">
					<div
						role="group"
						aria-label={`Tool group ${gIdx + 1}`}
						className="flex flex-col items-center gap-1"
					>
						{grp.map((tool) => (
							<button
								key={tool.id}
								type="button"
								aria-label={`${tool.label} (${tool.hotkey})`}
								aria-haspopup="menu"
								aria-expanded={flyout?.tool === tool.id}
								title={`${tool.label} (${tool.hotkey}) · Right-click or hold for options`}
								aria-pressed={activeTool === tool.id}
								onContextMenu={(e) => {
									e.preventDefault()
									clearHoldTimer()
									openFlyoutFor(tool.id, e.currentTarget)
								}}
								onPointerDown={(e) => {
									if (e.button !== 0) return
									const targetEl = e.currentTarget
									holdStartRef.current = { x: e.clientX, y: e.clientY }
									suppressClickRef.current = false
									holdTimerRef.current = window.setTimeout(() => {
										suppressClickRef.current = true
										openFlyoutFor(tool.id, targetEl)
									}, 320)
								}}
								onPointerMove={(e) => {
									if (!holdStartRef.current) return
									if (
										Math.hypot(
											e.clientX - holdStartRef.current.x,
											e.clientY - holdStartRef.current.y
										) > 6
									) {
										clearHoldTimer()
									}
								}}
								onPointerUp={clearHoldTimer}
								onPointerCancel={clearHoldTimer}
								onPointerLeave={clearHoldTimer}
								onClick={() => {
									if (suppressClickRef.current) {
										suppressClickRef.current = false
										return
									}
									setFlyout(null)
									selectTool(tool.id)
								}}
								className="relative flex items-center justify-center p-1.5"
							>
								{tool.id === 'marquee' ? (
									<MarqueeShapeIcon shape={marqueeShape} className="h-5 w-5" />
								) : (
									<ToolIcon tool={tool.id} className="h-5 w-5" />
								)}
								<svg
									width="4"
									height="4"
									viewBox="0 0 4 4"
									aria-hidden="true"
									className="pointer-events-none absolute right-0.5 bottom-0.5 opacity-55"
								>
									<polygon points="4,0 4,4 0,4" fill="currentColor" />
								</svg>
							</button>
						))}
					</div>
					{gIdx < groups.length - 1 && (
						<span
							role="separator"
							aria-orientation="horizontal"
							className="bg-border-subtle my-1 h-px w-5"
						/>
					)}
				</div>
			))}

			{flyout && flyoutOptions.length > 0 && (
				<div
					ref={flyoutRef}
					role="menu"
					aria-label={`${flyout.tool} alternatives`}
					style={{ top: clampedTop }}
					className="floating-panel bg-surface fixed left-12 z-50 w-52 p-1 text-xs shadow-lg"
				>
					{flyoutOptions.map((opt) => (
						<div key={opt.id}>
							{opt.dividerBefore && <div className="border-border-subtle my-1 border-t" />}
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									opt.onSelect()
									setFlyout(null)
								}}
								className={`hover:bg-hover flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left ${
									opt.active ? 'bg-accent-soft text-accent font-medium' : ''
								}`}
							>
								<span className="flex min-w-0 items-center gap-1.5">
									<span className="flex h-3 w-3 shrink-0 items-center justify-center">
										{opt.active && <Check className="h-3 w-3" aria-hidden="true" />}
									</span>
									<span className="truncate">{opt.label}</span>
								</span>
								{opt.hint && (
									<span className="text-ink-faint shrink-0 font-mono text-[10px]">{opt.hint}</span>
								)}
							</button>
						</div>
					))}
				</div>
			)}
		</div>
	)
}
