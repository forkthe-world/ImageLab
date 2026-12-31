// Interactive Depth-Slice Z-Plane Gizmo
// -------------------------------------
// Description: Compact side-view cross-section showing each visible layer's Z plane and
// pointer-draggable 3D light Z pins for visual backlighting & shadow positioning.

import { useRef, useState } from 'react'
import { useT } from '../../lib/i18n'
import type { Layer, Light3D } from '../../lib/types'
import { computeLayerBaseZ, DEFAULT_LAYER_DEPTH_SPREAD } from '../../lib/webgl/pbrMath'

type Props = {
	layers: Layer[]
	selectedLayerId: string | null
	lights: Light3D[]
	selectedLightId: string | null
	layerDepthSpread: number
	onSelectLight: (id: string) => void
	onUpdateLightZ: (id: string, z: number) => void
	onCommitLightZ: () => void
}

const MAX_Z = 1.2

export function DepthSliceGizmo({
	layers,
	selectedLayerId,
	lights,
	selectedLightId,
	layerDepthSpread,
	onSelectLight,
	onUpdateLightZ,
	onCommitLightZ
}: Props) {
	const t = useT()
	const trackRef = useRef<HTMLDivElement>(null)
	const [draggingId, setDraggingId] = useState<string | null>(null)
	const spread = layerDepthSpread ?? DEFAULT_LAYER_DEPTH_SPREAD

	const zFromClientX = (clientX: number) => {
		const rect = trackRef.current?.getBoundingClientRect()
		if (!rect || rect.width <= 1) return 0.5
		const norm = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
		return Math.round(norm * MAX_Z * 100) / 100
	}

	return (
		<div className="bg-surface border-border-subtle space-y-1 rounded border p-1.5">
			<div className="flex items-center justify-between text-[10px]">
				<span className="text-ink-muted font-semibold uppercase">{t('depthSliceTitle')}</span>
				<span className="font-mono-num text-ink-faint">
					0.00 {t('depthSliceBack')} → {MAX_Z.toFixed(1)} {t('depthSliceFront')}
				</span>
			</div>

			<div
				ref={trackRef}
				className="bg-well border-border-subtle relative h-10 w-full overflow-hidden rounded border"
			>
				{/* Subtle depth grid lines */}
				{[0.25, 0.5, 0.75].map((tick) => (
					<span
						key={tick}
						style={{ left: `${tick * 100}%` }}
						className="bg-border-subtle/50 pointer-events-none absolute top-0 bottom-0 w-px"
						aria-hidden="true"
					/>
				))}

				{/* Layer Z planes (clean ticks; show active layer label only so close planes never overlap) */}
				{layers.map((layer) => {
					if (!layer.visible) return null
					const baseZ = computeLayerBaseZ(layer.zDepth, spread)
					const leftPct = Math.max(2, Math.min(98, (baseZ / MAX_Z) * 100))
					const isSel = layer.id === selectedLayerId
					const alignRight = leftPct > 72
					return (
						<div
							key={layer.id}
							style={{ left: `${leftPct}%` }}
							title={`${layer.name} · Plane Z: ${baseZ.toFixed(2)}`}
							className={`pointer-events-none absolute top-1 bottom-1 -translate-x-1/2 border-l-2 ${
								isSel ? 'border-border-strong z-10' : 'border-ink-faint/45'
							}`}
						>
							{isSel && (
								<span
									className={`text-accent bg-well/85 block max-w-[82px] truncate rounded px-1 text-[8.5px] leading-tight font-semibold ${
										alignRight ? '-translate-x-full pr-1.5' : 'ml-1'
									}`}
								>
									{layer.name}
								</span>
							)}
						</div>
					)
				})}

				{/* Draggable Light Z pins */}
				{lights.map((light) => {
					const leftPct = Math.max(3, Math.min(97, (light.z / MAX_Z) * 100))
					const isSel = light.id === selectedLightId || light.id === draggingId
					return (
						<button
							key={light.id}
							type="button"
							title={`${light.name} · Z: ${light.z.toFixed(2)} (drag)`}
							aria-label={`${light.name} Z ${light.z.toFixed(2)}`}
							onPointerDown={(e) => {
								e.preventDefault()
								e.currentTarget.setPointerCapture(e.pointerId)
								onSelectLight(light.id)
								setDraggingId(light.id)
								onUpdateLightZ(light.id, zFromClientX(e.clientX))
							}}
							onPointerMove={(e) => {
								if (draggingId !== light.id) return
								onUpdateLightZ(light.id, zFromClientX(e.clientX))
							}}
							onPointerUp={(e) => {
								if (draggingId !== light.id) return
								try {
									e.currentTarget.releasePointerCapture(e.pointerId)
								} catch {
									// Ignore if capture already released
								}
								setDraggingId(null)
								onCommitLightZ()
							}}
							style={{ left: `${leftPct}%`, backgroundColor: light.color }}
							className={`absolute bottom-1.5 h-3.5 w-3.5 -translate-x-1/2 cursor-ew-resize rounded-full border shadow-xs transition-transform ${
								isSel ? 'border-surface ring-border-strong scale-115 ring-2' : 'border-ink/60'
							} ${light.enabled ? 'opacity-100' : 'opacity-40'}`}
						/>
					)
				})}
			</div>
		</div>
	)
}
