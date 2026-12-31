// Native Keyboard Shortcuts <dialog>
// ----------------------------------
// Description: Compact searchable reference dialog listing all ImageLab canvas, view,
// layer, brush, and file shortcuts in 3 focused columns.

import { Search, X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { useT, useTr } from '../../lib/i18n'
import { formatShortcut, isMacPlatform } from '../../lib/shortcuts'
import { useStudioStore } from '../../store/studioStore'
import { useNativeDialog } from './useNativeDialog'

const SHORTCUT_GROUPS = [
	{
		id: 'tools',
		title: 'Tools',
		items: [
			['V', 'Move & Transform'],
			['A', 'Direct Select (Nodes)'],
			['M / Shift+M', 'Marquee'],
			['L / Shift+L', 'Lasso (Free / Poly / Mag)'],
			['W / Shift+W', 'Smart Select / Wand'],
			['C', 'Crop & Expand'],
			['N / Shift+N', 'Pixel Pencil'],
			['J / Shift+J', 'Spot Heal / Clone · Vector Graph'],
			['O / Shift+O', 'Dodge / Burn · Artboards'],
			['B', 'Brush'],
			['E / Shift+E', 'Eraser (Pixel / Mask)'],
			['G / Shift+G', 'Gradient / Bucket'],
			['P / Shift+P', 'Bezier Pen · Perspective Grid'],
			['U / Shift+U', 'Vector Shapes · Gradient Mesh'],
			['T / Shift+T', 'Text · Touch Type'],
			['Shift+S', 'Symbol Sprayer'],
			['K / Shift+K', '3D Light · Live Paint'],
			['I / Alt+Click', 'Eyedropper'],
			['H / Space', 'Hand Pan'],
			['Z / Alt+Click', 'Zoom In / Out']
		]
	},
	{
		id: 'view',
		title: 'View & Selection',
		items: [
			['Ctrl+R', 'Toggle Rulers'],
			[isMacPlatform() ? 'Cmd+Shift+H' : 'Ctrl+H', 'Toggle Extras (All Overlays)'],
			['Ctrl+;', 'Toggle Guides Only'],
			['Ctrl+Shift+;', 'Toggle Snap'],
			["Ctrl+'", 'Toggle Grid'],
			['Ctrl+0 / Ctrl+1', 'Fit Canvas / 100%'],
			['Ctrl++ / Ctrl+-', 'Zoom In / Out'],
			['Ctrl+\\', 'Focus Mode'],
			['Ctrl+Shift+\\', 'Toggle Side Docks'],
			['Ctrl+A', 'Select All (Nodes / Pixels / Layers)'],
			['Ctrl+D', 'Deselect (or Duplicate Layer)'],
			['Ctrl+Shift+I', 'Invert Selection'],
			['Alt+Del / Ctrl+Del', 'Fill FG / BG in Selection'],
			['Q', 'Rubylith Mask Overlay'],
			['Hold \\', 'Before / After (Unlit)'],
			['/', 'Command Palette'],
			['?', 'Keyboard Shortcuts']
		]
	},
	{
		id: 'layers',
		title: 'Layers, Brush & Files',
		items: [
			['Ctrl+Shift+N', 'New Blank Layer'],
			['Ctrl+C / Ctrl+X / Ctrl+V', 'Copy / Cut / Paste Selection or Layer'],
			['Ctrl+Shift+C', 'Copy Merged (Selection or Canvas)'],
			['Ctrl+J / Ctrl+Shift+J', 'Layer via Copy / Layer via Cut'],
			['Ctrl+G / Ctrl+Shift+G', 'Group / Ungroup'],
			['Ctrl+E', 'Merge Down / Selected'],
			['Ctrl+Alt+Shift+E', 'Stamp Visible Layer'],
			['Ctrl+[ / Ctrl+]', 'Move Layer Down / Up'],
			['Ctrl+Shift+[ / ]', 'Send to Back / Bring to Front'],
			['Ctrl+Alt+G', 'Toggle Clipping Mask'],
			['Ctrl+I', 'Invert Active Mask'],
			['Arrows / Shift+Arrows', 'Nudge 1 / 10 px'],
			['[ / ] · { / }', 'Brush Size / Hardness'],
			['Alt+Right-Drag', 'Live Brush Size & Hardness'],
			['X / D', 'Swap / Reset Colors'],
			['Ctrl+Z / Ctrl+Shift+Z', 'Undo / Redo'],
			['Ctrl+Y', 'Outline View (Vector Wireframe)'],
			['Alt+Ctrl+Y', 'Pixel Preview (1×)'],
			['Ctrl+S / Ctrl+Shift+S', 'Save / Save As (.ilb)'],
			['Ctrl+Shift+L', 'Project Library & Starters'],
			['Ctrl+Shift+E', 'Export Studio'],
			['Ctrl+Alt+E', 'Quick Export (Last Preset)'],
			['Ctrl+N / Ctrl+K', 'New Project / Settings'],
			['Ctrl+Alt+C', 'Crop & Canvas Resize']
		]
	}
] as const

export function ShortcutsDialog() {
	const tr = useTr()
	const t = useT()
	const open = useStudioStore((s) => s.shortcutsOpen)
	const setShortcutsOpen = useStudioStore((s) => s.setShortcutsOpen)
	const [query, setQuery] = useState('')

	const dialogRef = useRef<HTMLDialogElement>(null)
	useNativeDialog(dialogRef, open, () => {
		setQuery('')
		setShortcutsOpen(false)
	})

	const filtered = useMemo(() => {
		const q = query.trim().toLowerCase()
		if (!q) return SHORTCUT_GROUPS
		return SHORTCUT_GROUPS.map((grp) => ({
			...grp,
			items: grp.items.filter(
				([key, desc]) => key.toLowerCase().includes(q) || desc.toLowerCase().includes(q)
			)
		})).filter((grp) => grp.items.length > 0)
	}, [query])

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="shortcuts-dialog-title"
			className="w-[780px] max-w-[95vw]"
		>
			<div className="border-border-subtle flex items-center justify-between gap-3 border-b px-4 py-2.5">
				<h1 id="shortcuts-dialog-title" className="text-[13.5px] font-semibold tracking-tight">
					{t('shortcutsTitle')}
				</h1>
				<div className="relative flex max-w-[240px] min-w-0 flex-1 items-center">
					<Search
						className="text-ink-faint pointer-events-none absolute left-2 h-3 w-3"
						aria-hidden="true"
					/>
					<input
						type="search"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder={tr('Filter shortcuts…')}
						aria-label={tr('Filter shortcuts')}
						className="ds-select h-6 w-full pr-2 pl-6 text-[11px]"
					/>
				</div>
				<button
					type="button"
					aria-label={t('close')}
					onClick={() => dialogRef.current?.close()}
					className="hover:bg-hover rounded p-1"
				>
					<X className="h-4 w-4" aria-hidden="true" />
				</button>
			</div>

			<div className="grid max-h-[72vh] grid-cols-1 gap-4 overflow-y-auto p-4 text-[11.5px] md:grid-cols-3">
				{filtered.map((grp) => (
					<div key={grp.id} className="space-y-1.5">
						<h2 className="text-ink-muted text-[10px] font-semibold uppercase">{grp.title}</h2>
						<div className="space-y-0.5">
							{grp.items.map(([key, desc]) => (
								<div key={key} className="flex items-center justify-between gap-2 py-0.5">
									<span className="text-ink-muted truncate">{desc}</span>
									<kbd className="bg-panel border-border-subtle shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9.5px]">
										{formatShortcut(key)}
									</kbd>
								</div>
							))}
						</div>
					</div>
				))}
				{filtered.length === 0 && (
					<div className="text-ink-faint col-span-full py-8 text-center text-xs">
						{tr('No matching shortcuts')}
					</div>
				)}
			</div>
		</dialog>
	)
}
