// Inline Expandable Vector Group Tree Rows
// ----------------------------------------
// Description: Compact, progressive-disclosure nested VectorNode tree rendered directly beneath
// an expanded Vector Group row inside LayersPanel (eye, lock, double-click rename, swatch dot,
// click / Ctrl+Click cross-group selection, ↑/↓ Z-reorder, and ↗ Promote to standalone layer).

import {
	ArrowDown,
	ArrowUp,
	ArrowUpRight,
	ChevronDown,
	ChevronRight,
	Eye,
	EyeOff,
	Folder,
	Lock,
	Type,
	Unlock
} from 'lucide-react'
import { useState } from 'react'
import {
	countVectorSceneLeaves,
	getPrimaryVectorNodeColor,
	type VectorGroupNode,
	type VectorScene,
	type VectorTargetRef
} from '../../../lib/vector'
import { useTr } from '../../../lib/i18n'

interface VectorSceneTreeRowsProps {
	layerId: string
	scene: VectorScene
	parentLocked: boolean
	selectedTargets: readonly VectorTargetRef[]
	onSelectNode: (nodeId: string, additive: boolean) => void
	onToggleVisible: (nodeId: string) => void
	onToggleLock: (nodeId: string) => void
	onRenameNode: (nodeId: string, name: string) => void
	onReorderNode: (nodeId: string, direction: 'up' | 'down') => void
	onExtractNode: (nodeId: string) => void
}

export function VectorSceneTreeRows({
	layerId,
	scene,
	parentLocked,
	selectedTargets,
	onSelectNode,
	onToggleVisible,
	onToggleLock,
	onRenameNode,
	onReorderNode,
	onExtractNode
}: VectorSceneTreeRowsProps) {
	const tr = useTr()
	const [collapsedSubIds, setCollapsedSubIds] = useState<Record<string, boolean>>({})
	const [renamingNodeId, setRenamingNodeId] = useState<string | null>(null)
	const [renameVal, setRenameVal] = useState('')

	const selectedNodeSet = new Set(
		selectedTargets
			.filter(
				(t): t is { kind: 'node'; layerId: string; nodeId: string } =>
					t.kind === 'node' && t.layerId === layerId
			)
			.map((t) => t.nodeId)
	)

	const renderChildren = (group: VectorGroupNode, depth: number) => {
		// Render top-to-bottom visual Z-order matching LayersPanel (last child = topmost)
		const visualList = [...group.children].reverse()
		return visualList.map((node, visIdx) => {
			const isSelected = selectedNodeSet.has(node.id)
			const isGroup = node.type === 'group'
			const isCollapsed = Boolean(collapsedSubIds[node.id])
			const isRenaming = renamingNodeId === node.id
			const swatchHex = getPrimaryVectorNodeColor(node)
			const isTop = visIdx === 0
			const isBottom = visIdx === visualList.length - 1
			const childCount = isGroup ? countVectorSceneLeaves(node) : 0

			return (
				<div key={node.id}>
					<div
						data-vector-node-id={node.id}
						data-vector-layer-id={layerId}
						aria-selected={isSelected}
						onClick={(e) => {
							e.stopPropagation()
							onSelectNode(node.id, e.ctrlKey || e.metaKey || e.shiftKey)
						}}
						style={{ paddingLeft: `${depth * 12 + 6}px` }}
						className={`group/vrow mb-0.5 flex h-6 cursor-pointer items-center gap-1 rounded pr-1 text-[11px] select-none ${
							isSelected
								? 'bg-accent-soft text-accent-ink font-medium'
								: 'hover:bg-hover/80 text-ink-muted'
						} ${!node.visible ? 'opacity-50' : ''}`}
					>
						{isGroup ? (
							<button
								type="button"
								aria-label={isCollapsed ? tr('Expand subgroup') : tr('Collapse subgroup')}
								onClick={(e) => {
									e.stopPropagation()
									setCollapsedSubIds((prev) => ({ ...prev, [node.id]: !prev[node.id] }))
								}}
								className="text-ink-faint hover:text-ink flex h-4 w-4 shrink-0 items-center justify-center rounded"
							>
								{isCollapsed ? (
									<ChevronRight className="h-3 w-3" aria-hidden="true" />
								) : (
									<ChevronDown className="h-3 w-3" aria-hidden="true" />
								)}
							</button>
						) : (
							<span className="w-3 shrink-0" aria-hidden="true" />
						)}

						{isGroup ? (
							<Folder className="text-accent h-3 w-3 shrink-0 opacity-85" aria-hidden="true" />
						) : node.type === 'text' ? (
							<Type className="text-ink-faint h-3 w-3 shrink-0" aria-hidden="true" />
						) : (
							<span
								aria-hidden="true"
								className="border-border-strong h-2.5 w-2.5 shrink-0 rounded-[3px] border"
								style={{
									backgroundColor: swatchHex ?? 'transparent'
								}}
							/>
						)}

						<div className="min-w-0 flex-1">
							{isRenaming ? (
								<input
									type="text"
									value={renameVal}
									autoFocus
									onClick={(e) => e.stopPropagation()}
									onChange={(e) => setRenameVal(e.target.value)}
									onBlur={() => {
										if (renameVal.trim()) onRenameNode(node.id, renameVal)
										setRenamingNodeId(null)
									}}
									onKeyDown={(e) => {
										e.stopPropagation()
										if (e.key === 'Enter') {
											if (renameVal.trim()) onRenameNode(node.id, renameVal)
											setRenamingNodeId(null)
										} else if (e.key === 'Escape') {
											setRenamingNodeId(null)
										}
									}}
									className="bg-well text-ink w-full rounded px-1 text-[11px]"
								/>
							) : (
								<div
									onDoubleClick={(e) => {
										e.stopPropagation()
										if (parentLocked || node.locked) return
										setRenamingNodeId(node.id)
										setRenameVal(node.name)
									}}
									className="flex items-center gap-1 truncate"
								>
									<span className="truncate">{node.name}</span>
									{isGroup && (
										<span className="text-ink-faint font-mono text-[9px]">{childCount}</span>
									)}
								</div>
							)}
						</div>

						{/* Hover micro-actions: Z-order + Promote to standalone layer */}
						{!parentLocked && !node.locked && (
							<div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/vrow:opacity-100">
								<button
									type="button"
									disabled={isTop}
									title={tr('Bring forward')}
									aria-label={tr('Bring forward')}
									onClick={(e) => {
										e.stopPropagation()
										onReorderNode(node.id, 'up')
									}}
									className="hover:bg-hover rounded p-0.5 disabled:opacity-25"
								>
									<ArrowUp className="h-2.5 w-2.5" aria-hidden="true" />
								</button>
								<button
									type="button"
									disabled={isBottom}
									title={tr('Send backward')}
									aria-label={tr('Send backward')}
									onClick={(e) => {
										e.stopPropagation()
										onReorderNode(node.id, 'down')
									}}
									className="hover:bg-hover rounded p-0.5 disabled:opacity-25"
								>
									<ArrowDown className="h-2.5 w-2.5" aria-hidden="true" />
								</button>
								<button
									type="button"
									title={tr('Promote to standalone layer')}
									aria-label={tr('Promote to standalone layer')}
									onClick={(e) => {
										e.stopPropagation()
										onExtractNode(node.id)
									}}
									className="hover:bg-hover text-accent rounded p-0.5"
								>
									<ArrowUpRight className="h-3 w-3" aria-hidden="true" />
								</button>
							</div>
						)}

						<button
							type="button"
							title={node.locked ? tr('Unlock vector object') : tr('Lock vector object')}
							aria-label={tr('Toggle vector object lock')}
							onClick={(e) => {
								e.stopPropagation()
								onToggleLock(node.id)
							}}
							className={`hover:bg-hover rounded p-0.5 ${
								node.locked ? 'text-accent opacity-100' : 'opacity-0 group-hover/vrow:opacity-65'
							}`}
						>
							{node.locked ? (
								<Lock className="h-2.5 w-2.5" aria-hidden="true" />
							) : (
								<Unlock className="h-2.5 w-2.5" aria-hidden="true" />
							)}
						</button>

						<button
							type="button"
							title={node.visible ? tr('Hide vector object') : tr('Show vector object')}
							aria-label={tr('Toggle vector object visibility')}
							onClick={(e) => {
								e.stopPropagation()
								onToggleVisible(node.id)
							}}
							className="hover:bg-hover rounded p-0.5"
						>
							{node.visible ? (
								<Eye className="h-3 w-3 opacity-75" aria-hidden="true" />
							) : (
								<EyeOff className="h-3 w-3 opacity-45" aria-hidden="true" />
							)}
						</button>
					</div>
					{isGroup && !isCollapsed && renderChildren(node, depth + 1)}
				</div>
			)
		})
	}

	return (
		<div
			data-vector-scene-tree={layerId}
			className="border-border-subtle/80 mb-1.5 ml-3.5 border-l pl-1"
		>
			{renderChildren(scene.root, 0)}
		</div>
	)
}
