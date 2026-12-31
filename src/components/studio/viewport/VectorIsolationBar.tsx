// Vector Group / SVG Isolation Breadcrumb Bar
// -------------------------------------------
// Description: Floating top-center Atelier pill shown when double-clicking into a hierarchical
// VectorScene layer, displaying the group path, quick fill swatch for selected child, and Done exit.

import { Check, ChevronRight, Layers } from 'lucide-react'
import { useMemo } from 'react'
import type { Layer, StudioDocument } from '../../../lib/types'
import {
	findVectorNodeById,
	resolveIsolatedGroupScope,
	resolveLayerVectorScene
} from '../../../lib/vector'
import type { VectorIsolationState } from '../../../lib/vector/vectorTypes'
import { useTr } from '../../../lib/i18n'

interface VectorIsolationBarProps {
	doc: StudioDocument
	isolation: VectorIsolationState
	onExitToDepth: (depth: number) => void
	onDone: () => void
	onRecolorSelected: (hex: string) => void
}

export function VectorIsolationBar({
	doc,
	isolation,
	onExitToDepth,
	onDone,
	onRecolorSelected
}: VectorIsolationBarProps) {
	const tr = useTr()
	const layer: Layer | undefined = doc.layers.find((l) => l.id === isolation.layerId)
	const scene = useMemo(
		() => (layer ? (layer.vectorScene ?? resolveLayerVectorScene(layer, doc.brandKit)) : null),
		[layer, doc.brandKit]
	)

	const scope = useMemo(
		() => (scene ? resolveIsolatedGroupScope(scene, isolation.groupPath) : null),
		[scene, isolation.groupPath]
	)

	const selectedNode = useMemo(() => {
		if (!scene || isolation.selectedNodeIds.length === 0) return null
		return findVectorNodeById(scene.root, isolation.selectedNodeIds[0]!)?.node ?? null
	}, [scene, isolation.selectedNodeIds])

	if (!layer || !scene || !scope) return null

	const activeFillHex = (() => {
		if (!selectedNode || selectedNode.type === 'group') return '#c4681e'
		const firstFill = selectedNode.appearance.fills.find(
			(f) => f.visible && f.paint.kind === 'solid'
		)
		return firstFill && firstFill.paint.kind === 'solid' ? firstFill.paint.color : '#c4681e'
	})()

	return (
		<nav
			aria-label={tr('Vector isolation')}
			className="ds-glass-hud absolute top-7 left-1/2 z-30 flex max-w-[calc(100%-3rem)] -translate-x-1/2 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] select-none"
		>
			<Layers className="text-accent h-3.5 w-3.5 shrink-0" aria-hidden="true" />

			<button
				type="button"
				onClick={() => onExitToDepth(0)}
				title={tr('Exit isolation')}
				className="text-ink-muted hover:text-ink max-w-[120px] truncate rounded px-1 py-0.5 transition-colors"
			>
				{doc.name}
			</button>

			<ChevronRight className="text-ink-faint h-3 w-3 shrink-0" aria-hidden="true" />

			<button
				type="button"
				onClick={() => onExitToDepth(0)}
				className={`max-w-[140px] truncate rounded px-1 py-0.5 transition-colors ${
					scope.labels.length === 0 ? 'text-ink font-semibold' : 'text-ink-muted hover:text-ink'
				}`}
			>
				{layer.name}
			</button>

			{scope.labels.map((lbl, idx) => {
				const isCurrent = idx === scope.labels.length - 1
				return (
					<span key={lbl.id} className="flex min-w-0 items-center gap-0.5">
						<ChevronRight className="text-ink-faint h-3 w-3 shrink-0" aria-hidden="true" />
						{isCurrent ? (
							<span className="text-ink max-w-[120px] truncate px-1 font-semibold">{lbl.name}</span>
						) : (
							<button
								type="button"
								onClick={() => onExitToDepth(idx + 1)}
								className="text-ink-muted hover:text-ink max-w-[120px] truncate rounded px-1 py-0.5 transition-colors"
							>
								{lbl.name}
							</button>
						)}
					</span>
				)
			})}

			{selectedNode && (
				<>
					<span className="bg-border-subtle mx-1 h-3.5 w-px shrink-0" aria-hidden="true" />
					<span className="text-ink-muted max-w-[110px] truncate px-0.5 text-[10.5px]">
						{selectedNode.name}
					</span>
					<div className="flex shrink-0 items-center gap-1">
						{['#c4681e', '#201815', '#1e7ac4', '#4a6b53', '#f9f6f1'].map((hex) => (
							<button
								key={hex}
								type="button"
								title={`Fill ${hex}`}
								aria-label={`Set fill ${hex}`}
								onClick={() => onRecolorSelected(hex)}
								className="border-border-strong h-3.5 w-3.5 shrink-0 rounded-full border transition-transform hover:scale-110"
								style={{ background: hex }}
							/>
						))}
						<label
							title={tr('Custom fill color')}
							className="border-border-strong inline-flex h-4.5 w-4.5 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border"
							style={{ background: activeFillHex }}
						>
							<input
								type="color"
								value={/^#[0-9a-f]{6}$/i.test(activeFillHex) ? activeFillHex : '#c4681e'}
								onInput={(e) => onRecolorSelected((e.target as HTMLInputElement).value)}
								onChange={(e) => onRecolorSelected(e.target.value)}
								aria-label={tr('Isolated element fill color')}
								className="h-6 w-6 cursor-pointer opacity-0"
							/>
						</label>
					</div>
				</>
			)}

			<span className="bg-border-subtle mx-1 h-3.5 w-px shrink-0" aria-hidden="true" />

			<button
				type="button"
				onClick={onDone}
				title={tr('Exit isolation (Esc)')}
				className="bg-accent text-accent-ink inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium transition hover:brightness-110"
			>
				<Check className="h-3 w-3" aria-hidden="true" />
				<span>{tr('Done')}</span>
			</button>
		</nav>
	)
}
