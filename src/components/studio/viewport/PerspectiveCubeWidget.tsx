// Compact Floating Perspective Plane Selector Cube (Phase 5B)
// -----------------------------------------------------------
// Description: Interactive isometric 3-face plane widget floating cleanly in the viewport corner
// whenever the Perspective Grid is visible (Left = Copper, Right = Sage, Floor = Slate; Zero Purple).

import { X } from 'lucide-react'
import type { PerspectiveGridSpec, PerspectivePlaneId } from '../../../lib/types'
import { useTr } from '../../../lib/i18n'

interface Props {
	grid: PerspectiveGridSpec
	onSelectPlane: (plane: PerspectivePlaneId) => void
	onClose: () => void
}

const PLANE_COLOR: Record<Exclude<PerspectivePlaneId, 'none'>, string> = {
	left: '#c4681e',
	right: '#3e6b58',
	floor: '#4f6b7d'
}

export function PerspectiveCubeWidget({ grid, onSelectPlane, onClose }: Props) {
	const tr = useTr()
	const active = grid.activePlane
	const is1Pt = grid.mode === '1-point'

	return (
		<div
			role="region"
			aria-label={tr('Perspective Plane Selector')}
			className="ds-glass-hud absolute top-7 left-7 z-30 flex items-center gap-2 rounded-lg px-2 py-1.5 text-[10px] select-none"
		>
			{/* Interactive 3-Face Isometric Plane Cube */}
			<svg
				width="34"
				height="34"
				viewBox="0 0 36 36"
				aria-label={tr('Click cube face to select perspective plane')}
				className="shrink-0"
			>
				{/* Left Face */}
				<polygon
					points="4,10 18,4 18,22 4,28"
					fill={PLANE_COLOR.left}
					fillOpacity={active === 'left' ? 0.85 : 0.24}
					stroke={PLANE_COLOR.left}
					strokeWidth={active === 'left' ? 1.8 : 1}
					className="cursor-pointer transition-opacity hover:opacity-95"
					onClick={() => onSelectPlane('left')}
				>
					<title>{tr('Left Plane (Key 1)')}</title>
				</polygon>
				{/* Right / Front Face */}
				<polygon
					points="18,4 32,10 32,28 18,22"
					fill={PLANE_COLOR.right}
					fillOpacity={active === 'right' ? 0.85 : 0.24}
					stroke={PLANE_COLOR.right}
					strokeWidth={active === 'right' ? 1.8 : 1}
					className="cursor-pointer transition-opacity hover:opacity-95"
					onClick={() => onSelectPlane('right')}
				>
					<title>{is1Pt ? tr('Front Wall (Key 2)') : tr('Right Plane (Key 2)')}</title>
				</polygon>
				{/* Floor Face */}
				<polygon
					points="4,28 18,22 32,28 18,34"
					fill={PLANE_COLOR.floor}
					fillOpacity={active === 'floor' ? 0.88 : 0.24}
					stroke={PLANE_COLOR.floor}
					strokeWidth={active === 'floor' ? 1.8 : 1}
					className="cursor-pointer transition-opacity hover:opacity-95"
					onClick={() => onSelectPlane('floor')}
				>
					<title>{tr('Floor Plane (Key 3)')}</title>
				</polygon>
			</svg>

			<div className="flex flex-col gap-1">
				<div className="flex items-center justify-between gap-2">
					<span className="text-ink-muted font-mono text-[9.5px] font-semibold uppercase">
						{grid.mode}
					</span>
					<button
						type="button"
						aria-label={tr('Hide Perspective Grid')}
						title={tr('Hide Perspective Grid')}
						onClick={onClose}
						className="text-ink-muted hover:text-ink hover:bg-hover rounded p-0.5"
					>
						<X className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>
				<div
					className="flex items-center gap-0.5"
					role="group"
					aria-label={tr('Active perspective plane')}
				>
					{(
						[
							{ id: 'left', label: '1 L' },
							{ id: 'right', label: is1Pt ? '2 F' : '2 R' },
							{ id: 'floor', label: '3 G' },
							{ id: 'none', label: 'Off' }
						] as const
					).map((item) => (
						<button
							key={item.id}
							type="button"
							aria-pressed={active === item.id}
							onClick={() => onSelectPlane(item.id)}
							className={`h-4 rounded px-1 font-mono text-[9.5px] font-medium transition-colors ${
								active === item.id
									? 'bg-accent-soft text-accent-ink'
									: 'text-ink-muted hover:bg-hover hover:text-ink'
							}`}
						>
							{item.label}
						</button>
					))}
				</div>
			</div>
		</div>
	)
}
