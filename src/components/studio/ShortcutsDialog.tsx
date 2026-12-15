// Native Keyboard Shortcuts <dialog>
// ----------------------------------
// Description: Compact reference dialog listing all ImageLab canvas, layer, and AI shortcuts.

import { X } from 'lucide-react'
import { useRef } from 'react'
import { useT } from '../../lib/i18n'
import { formatShortcut } from '../../lib/shortcuts'
import { useStudioStore } from '../../store/studioStore'
import { useNativeDialog } from './useNativeDialog'

const SHORTCUT_GROUPS = [
	{
		titleKey: 'shortcutsGroupTools' as const,
		items: [
			['V', 'Move & Transform'],
			['A', 'Direct Select (Bezier Nodes & Handles)'],
			['M / Shift+M', 'Rectangular / Elliptical Marquee'],
			['L / Shift+L', 'Freehand / Polygonal / Magnetic Lasso'],
			['W / Shift+W', 'Smart Object / Quick Brush / Wand / Range'],
			['C', 'Crop & Generative Expand'],
			['N / Shift+N', 'Pixel Pencil (1px / 2px + Mirror-X)'],
			['J / Shift+J', 'Spot Healing Brush / Clone Stamp'],
			['O / Shift+O', 'Dodge / Burn / Sponge Tonal Brush'],
			['B', 'Brush (Layer Pixels / Mask / AI Mask)'],
			['E / Shift+E', 'Pixel Alpha Eraser / Mask Eraser'],
			['G / Shift+G', 'Linear / Radial / Conic Gradient & Bucket'],
			['P / Shift+P', 'Bezier Pen / Curvature / Anchor +/-'],
			['U / Shift+U', 'Vector Shapes & Pathfinder Booleans'],
			['T', 'Click-to-Place Live Text'],
			['K', '3D Light Gizmo (Shift+Drag Z)'],
			['I / Alt+Click', 'Eyedropper Color Sampler'],
			['H / Space', 'Hand Pan Canvas'],
			['Z', 'Zoom In / Alt+Click Zoom Out']
		]
	},
	{
		titleKey: 'shortcutsGroupWorkspace' as const,
		items: [
			['X', 'Swap Foreground / Background Colors'],
			['D', 'Reset Default Colors (or White/Black on Mask)'],
			['\\', 'Toggle Rubylith Mask Overlay'],
			['[ / ]', 'Decrease / Increase Brush Size'],
			['{ / }', 'Decrease / Increase Brush Hardness'],
			['Alt+Right-Drag', 'Live Brush Size & Hardness'],
			['Right-Click Canvas', 'Active Tool Parameters Helper'],
			['Ctrl+D', 'Deselect Active Selection'],
			['Ctrl+J', 'Duplicate Layer / Selection to Layer'],
			['Ctrl+Shift+I', 'Invert Active Selection'],
			['Ctrl+I', 'Invert Active Layer Mask'],
			['Arrows / Shift+Arrows', 'Nudge Layer or Vector Node 1 / 10 px'],
			['Enter / Esc (Pen)', 'Finish Open Bezier Path'],
			['Delete / Backspace', 'Delete Selected Node or Layer'],
			['Ctrl+Z / Ctrl+Shift+Z', 'Undo / Redo (also Ctrl+Y)'],
			['Ctrl+S / Ctrl+Shift+E', 'Save .imagelab / Export Studio'],
			['Ctrl+\\ / Ctrl+Shift+\\', 'Focus Mode / Toggle Side Docks'],
			['/', 'Focus Command Palette']
		]
	}
] as const

export function ShortcutsDialog() {
	const t = useT()
	const open = useStudioStore((s) => s.shortcutsOpen)
	const setShortcutsOpen = useStudioStore((s) => s.setShortcutsOpen)

	const dialogRef = useRef<HTMLDialogElement>(null)
	useNativeDialog(dialogRef, open, () => setShortcutsOpen(false))

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="shortcuts-dialog-title"
			className="w-[540px]"
		>
			<div className="border-border-subtle flex items-center justify-between border-b px-4 py-3">
				<h1 id="shortcuts-dialog-title" className="text-[13.5px] font-semibold tracking-tight">
					{t('shortcutsTitle')}
				</h1>
				<button
					type="button"
					aria-label={t('close')}
					onClick={() => dialogRef.current?.close()}
					className="hover:bg-hover rounded p-1"
				>
					<X className="h-4 w-4" aria-hidden="true" />
				</button>
			</div>

			<div className="grid grid-cols-2 gap-4 p-4 text-xs">
				{SHORTCUT_GROUPS.map((grp) => (
					<div key={grp.titleKey} className="space-y-2">
						<h2 className="text-ink-muted text-[10px] font-semibold uppercase">
							{t(grp.titleKey)}
						</h2>
						<div className="space-y-1">
							{grp.items.map(([key, desc]) => (
								<div key={key} className="flex items-center justify-between gap-2 py-0.5">
									<span className="text-ink-muted">{desc}</span>
									<kbd className="bg-panel border-border-subtle shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px]">
										{formatShortcut(key)}
									</kbd>
								</div>
							))}
						</div>
					</div>
				))}
			</div>
		</dialog>
	)
}
