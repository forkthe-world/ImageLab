// Native Keyboard Shortcuts <dialog>
// ----------------------------------
// Description: Compact reference dialog listing all ImageLab canvas, layer, and AI shortcuts.

import { X } from 'lucide-react'
import { useRef } from 'react'
import { useT } from '../../lib/i18n'
import { useStudioStore } from '../../store/studioStore'
import { useNativeDialog } from './useNativeDialog'

const SHORTCUT_GROUPS = [
	{
		title: 'Tools',
		items: [
			['V', 'Select / Move / Resize / Rotate'],
			['H / Space', 'Pan Canvas'],
			['Z / Alt+Click', 'Zoom In / Out'],
			['B / E', 'Mask Brush / Eraser'],
			['D', 'Doodle Annotation Ink'],
			['T', 'Click-to-Place Live Text'],
			['L', '3D Light Gizmo (Shift+Drag Z)'],
			['K', 'Object Cutout RGBA'],
			['I', 'Eyedropper Color Loupe'],
			['W', 'Before / After Split Wipe']
		]
	},
	{
		title: 'Layers & Editing',
		items: [
			['Arrows / Shift+Arrows', 'Nudge 1 px / 10 px'],
			['Ctrl/Cmd + D', 'Duplicate Selected Layer'],
			['Ctrl/Cmd + ] / [', 'Raise / Lower Layer'],
			['[ / ]', 'Decrease / Increase Brush Size'],
			['Alt + Eye Click', 'Solo / Unsolo Layer'],
			['Delete / Backspace', 'Delete Selected Layer'],
			['Ctrl/Cmd + Z / Y', 'Undo / Redo'],
			['Ctrl/Cmd + S / E', 'Save .imagelab / Export'],
			['Ctrl/Cmd + 0', 'Fit Artboard to View'],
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
			className="w-[520px]"
		>
			<div className="border-border-subtle flex items-center justify-between border-b px-4 py-3">
				<h1 id="shortcuts-dialog-title" className="font-heading text-base">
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
					<div key={grp.title} className="space-y-2">
						<h2 className="text-ink-muted font-semibold uppercase text-[10px]">{grp.title}</h2>
						<div className="space-y-1">
							{grp.items.map(([key, desc]) => (
								<div key={key} className="flex items-center justify-between gap-2 py-0.5">
									<span className="text-ink-muted">{desc}</span>
									<kbd className="bg-panel border-border-subtle shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px]">
										{key}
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

