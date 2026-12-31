import { ChevronDown, ChevronRight, Eye, EyeOff, Folder, Lock, Unlock } from 'lucide-react'
import { useState } from 'react'
import type { StudioDocument } from '../../../lib/types'
import { StudioSlider } from '../StudioSlider'
import { useTr } from '../../../lib/i18n'

type LayerGroup = NonNullable<StudioDocument['groups']>[number]

interface LayerGroupHeaderProps {
	group: LayerGroup
	childCount: number
	selected: boolean
	isDropTarget?: boolean
	onSelect: () => void
	onToggleCollapsed: () => void
	onToggleVisible: () => void
	onToggleLocked: () => void
	onOpacityChange: (opacity: number) => void
	onOpacityCommit: () => void
	onRename: (name: string) => void
	onUngroup: () => void
	ungroupLabel: string
}

export function LayerGroupHeader({
	group,
	childCount,
	selected,
	isDropTarget = false,
	onSelect,
	onToggleCollapsed,
	onToggleVisible,
	onToggleLocked,
	onOpacityChange,
	onOpacityCommit,
	onRename,
	onUngroup,
	ungroupLabel
}: LayerGroupHeaderProps) {
	const tr = useTr()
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
		<div
			data-layer-group-drop={group.id}
			aria-selected={selected}
			onClick={onSelect}
			className={`group mb-1 rounded border px-1.5 py-1 text-[11px] transition-colors ${
				isDropTarget
					? 'border-accent bg-accent-soft'
					: selected
						? 'ds-glass-active-row border-border-strong'
						: 'bg-elevated border-border-subtle hover:border-border-strong'
			}`}
		>
			<div className="flex items-center gap-1">
				<button
					type="button"
					onClick={(e) => {
						e.stopPropagation()
						onToggleCollapsed()
					}}
					aria-label={group.collapsed ? tr('Expand folder') : tr('Collapse folder')}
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
						onClick={(e) => e.stopPropagation()}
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
						onDoubleClick={(e) => {
							e.stopPropagation()
							setDraft(group.name)
							setRenaming(true)
						}}
						title={tr('Click to select group · Double-click to rename · Drop layer to move in')}
						className="min-w-0 flex-1 cursor-pointer truncate font-semibold"
					>
						{group.name}
					</span>
				)}
				<span className="text-ink-faint font-mono-num text-[10px]">
					{Math.round(group.opacity * 100)}% · {childCount}
				</span>
				<button
					type="button"
					title={tr('Toggle group visibility')}
					aria-label={tr('Toggle group visibility')}
					onClick={(e) => {
						e.stopPropagation()
						onToggleVisible()
					}}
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
					title={tr('Toggle group lock')}
					aria-label={tr('Toggle group lock')}
					onClick={(e) => {
						e.stopPropagation()
						onToggleLocked()
					}}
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
					onClick={(e) => {
						e.stopPropagation()
						onUngroup()
					}}
					className="text-ink-muted hover:text-ink rounded px-1 text-[10px]"
				>
					×
				</button>
			</div>
			{selected && (
				<div
					className="border-border-subtle/70 mt-1 border-t pt-1"
					onClick={(e) => e.stopPropagation()}
				>
					<StudioSlider
						label="Opacity"
						ariaLabel={`${group.name} opacity`}
						value={group.opacity}
						defaultValue={1}
						min={0}
						max={1}
						step={0.01}
						displayScale={100}
						decimals={0}
						unit="%"
						onChange={onOpacityChange}
						onCommit={onOpacityCommit}
						className="flex items-center gap-1.5 text-[10px]"
						readoutClassName="font-mono-num w-8 shrink-0 text-right text-[10px]"
					/>
				</div>
			)}
		</div>
	)
}
