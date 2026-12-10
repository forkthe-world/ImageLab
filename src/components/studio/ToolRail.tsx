// Vertical ToolRail
// -----------------
// Description: Accessible vertical toolbar with roving focus for navigation, masking, text, 3D light, and inspection tools.

import { useRef } from 'react'
import { useT } from '../../lib/i18n'
import type { ToolId } from '../../lib/types'
import { useStudioStore } from '../../store/studioStore'
import { ToolIcon } from './StudioIcons'
import { useToolbarRoving } from './useToolbarRoving'

export function ToolRail() {
	const t = useT()
	const railRef = useRef<HTMLDivElement>(null)
	useToolbarRoving(railRef)

	const activeTool = useStudioStore((s) => s.activeTool)
	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const setInspectorTab = useStudioStore((s) => s.setInspectorTab)

	const groups: Array<Array<{ id: ToolId; label: string; hotkey: string }>> = [
		[
			{ id: 'select', label: t('toolSelect'), hotkey: 'V' },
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

	return (
		<div
			ref={railRef}
			role="toolbar"
			aria-orientation="vertical"
			aria-label="Studio tools"
			{...({ focusgroup: 'toolbar wrap block' } as Record<string, string>)}
			className="bg-toolbar border-border-subtle flex w-11 shrink-0 flex-col items-center gap-1 border-r py-2 select-none"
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
								title={`${tool.label} (${tool.hotkey})`}
								aria-pressed={activeTool === tool.id}
								onClick={() => {
									setActiveTool(tool.id)
									if (tool.id === 'text') {
										setInspectorTab('layer')
									} else if (tool.id === 'light') {
										setInspectorTab('relight')
									} else if (tool.id === 'cutout') {
										setInspectorTab('ai')
									}
								}}
								className="flex items-center justify-center p-1.5"
							>
								<ToolIcon tool={tool.id} className="h-5 w-5" />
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
		</div>
	)
}
