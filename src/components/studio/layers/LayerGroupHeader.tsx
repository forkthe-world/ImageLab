import { ChevronDown, ChevronRight, Eye, EyeOff, Folder, Lock, Unlock } from 'lucide-react'
import { useState } from 'react'
import type { StudioDocument } from '../../../lib/types'

type LayerGroup = NonNullable<StudioDocument['groups']>[number]

interface LayerGroupHeaderProps {
	group: LayerGroup
	childCount: number
	onToggleCollapsed: () => void
	onToggleVisible: () => void
	onToggleLocked: () => void
	onRename: (name: string) => void
	onUngroup: () => void
	ungroupLabel: string
}

export function LayerGroupHeader({
	group,
	childCount,
	onToggleCollapsed,
	onToggleVisible,
	onToggleLocked,
	onRename,
	onUngroup,
	ungroupLabel
}: LayerGroupHeaderProps) {
	const [renaming, setRenaming] = useState(false)
	const [draft, setDraft] = useState(group.name)

	const commitRename = () => {
		const trimmed = draft.trim()
		if (trimmed && trimmed !== group.name) {
			onRename(trimmed)
		}
		setRenaming(false)
	}

	return (
		<div className="bg-elevated border-border-subtle group mb-1 flex items-center gap-1 rounded border px-1.5 py-1 text-[11px]">
			<button
				type="button"
				onClick={onToggleCollapsed}
				aria-label={group.collapsed ? 'Expand folder' : 'Collapse folder'}
				className="hover:bg-hover rounded p-0.5"
			>
				{group.collapsed ? (
					<ChevronRight className="h-3 w-3" aria-hidden="true" />
				) : (
					<ChevronDown className="h-3 w-3" aria-hidden="true" />
				)}
			</button>
			<Folder className="text-accent h-3.5 w-3.5 shrink-0" aria-hidden="true" />
			{renaming ? (
				<input
					id={`layer-group-rename-${group.id}`}
					name="layerGroupName"
					type="text"
					value={draft}
					autoFocus
					onChange={(e) => setDraft(e.target.value)}
					onBlur={commitRename}
					onKeyDown={(e) => {
						if (e.key === 'Enter') commitRename()
						else if (e.key === 'Escape') setRenaming(false)
					}}
					className="bg-well min-w-0 flex-1 rounded px-1 text-[11px] font-semibold"
				/>
			) : (
				<span
					onDoubleClick={() => {
						setDraft(group.name)
						setRenaming(true)
					}}
					title="Double-click to rename group"
					className="min-w-0 flex-1 cursor-text truncate font-semibold"
				>
					{group.name}
				</span>
			)}
			<span className="text-ink-faint font-mono-num text-[10px]">({childCount})</span>
			<button
				type="button"
				title="Toggle group visibility"
				aria-label="Toggle group visibility"
				onClick={onToggleVisible}
				className="hover:bg-hover rounded p-0.5"
			>
				{group.visible ? (
					<Eye className="h-3 w-3 opacity-70" aria-hidden="true" />
				) : (
					<EyeOff className="h-3 w-3 opacity-35" aria-hidden="true" />
				)}
			</button>
			<button
				type="button"
				title="Toggle group lock"
				aria-label="Toggle group lock"
				onClick={onToggleLocked}
				className={`hover:bg-hover rounded p-0.5 ${
					group.locked ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
				}`}
			>
				{group.locked ? (
					<Lock className="text-amber h-3 w-3" aria-hidden="true" />
				) : (
					<Unlock className="h-3 w-3 opacity-45" aria-hidden="true" />
				)}
			</button>
			<button
				type="button"
				title={ungroupLabel}
				aria-label={ungroupLabel}
				onClick={onUngroup}
				className="text-ink-muted hover:text-ink rounded px-1 text-[10px]"
			>
				×
			</button>
		</div>
	)
}
