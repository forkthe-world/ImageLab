// Smart Container Breadcrumb Isolation Bar
// ----------------------------------------
// Description: Floating top-center Atelier breadcrumb bar shown in the Viewport whenever
// editing inside one or more nested Smart Containers, with 1-click ancestor jump & Done commit.

import { Box, Check, ChevronRight } from 'lucide-react'
import type { SmartEditFrame } from '../../../lib/types'
import { useTr } from '../../../lib/i18n'

interface SmartBreadcrumbBarProps {
	rootDocName: string
	stack: SmartEditFrame[]
	onExitToDepth: (depth: number) => void
	onDone: () => void
}

export function SmartBreadcrumbBar({
	rootDocName,
	stack,
	onExitToDepth,
	onDone
}: SmartBreadcrumbBarProps) {
	const tr = useTr()
	if (stack.length === 0) return null

	return (
		<nav
			aria-label={tr('Smart Container isolation')}
			className="ds-glass-hud absolute top-7 left-1/2 z-30 flex max-w-[calc(100%-3rem)] -translate-x-1/2 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] select-none"
		>
			<Box className="text-accent h-3.5 w-3.5 shrink-0" aria-hidden="true" />

			<button
				type="button"
				onClick={() => onExitToDepth(0)}
				title={`Commit & return to ${rootDocName}`}
				className="text-ink-muted hover:text-ink max-w-[140px] truncate rounded px-1 py-0.5 transition-colors"
			>
				{rootDocName}
			</button>

			{stack.map((frame, idx) => {
				const isCurrent = idx === stack.length - 1
				return (
					<span key={`${frame.sourceId}-${idx}`} className="flex min-w-0 items-center gap-0.5">
						<ChevronRight className="text-ink-faint h-3 w-3 shrink-0" aria-hidden="true" />
						{isCurrent ? (
							<span className="text-ink max-w-[180px] truncate px-1 font-semibold">
								{frame.sourceName}
							</span>
						) : (
							<button
								type="button"
								onClick={() => onExitToDepth(idx + 1)}
								title={`Return to ${frame.sourceName}`}
								className="text-ink-muted hover:text-ink max-w-[140px] truncate rounded px-1 py-0.5 transition-colors"
							>
								{frame.sourceName}
							</button>
						)}
					</span>
				)
			})}

			<span className="bg-border-subtle mx-1 h-3.5 w-px shrink-0" aria-hidden="true" />

			<button
				type="button"
				onClick={onDone}
				title={tr('Save Smart Container edits & update all linked instances')}
				className="bg-accent text-accent-ink inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium transition hover:brightness-110"
			>
				<Check className="h-3 w-3" aria-hidden="true" />
				<span>{tr('Done')}</span>
			</button>
		</nav>
	)
}
