// Photoshop-Style Blend If Dual-Range Sliders (Alt-Split Feathering)
// ------------------------------------------------------------------
// Description: Interactive This Layer / Underlying Layer sliders for Gray/Red/Green/Blue
// channels with pointer-draggable handles and Alt+Drag split feathering (0..255).

import { RotateCcw } from 'lucide-react'
import { useRef, useState } from 'react'
import { normalizeBlendIfRange } from '../../../lib/layerFx/blendIfMath'
import {
	DEFAULT_BLEND_IF_RANGE,
	type BlendIfRange,
	type LayerBlendOptions
} from '../../../lib/layerFx/fxSchema'
import { useTr } from '../../../lib/i18n'

type ChannelId = 'gray' | 'red' | 'green' | 'blue'

const CHANNEL_GRADIENT: Record<ChannelId, string> = {
	gray: 'linear-gradient(to right, #111111, #f5f5f5)',
	red: 'linear-gradient(to right, #120909, #e04238)',
	green: 'linear-gradient(to right, #0a140d, #3db86a)',
	blue: 'linear-gradient(to right, #09101a, #3b82e0)'
}

function DualRangeBar({
	title,
	channel,
	min,
	minFeather,
	maxFeather,
	max,
	onChange
}: {
	title: string
	channel: ChannelId
	min: number
	minFeather: number
	maxFeather: number
	max: number
	onChange: (patch: { min: number; minFeather: number; maxFeather: number; max: number }) => void
}) {
	const tr = useTr()
	const trackRef = useRef<HTMLDivElement>(null)
	const [dragHandle, setDragHandle] = useState<'min' | 'minF' | 'maxF' | 'max' | null>(null)

	const clientToVal = (clientX: number) => {
		const el = trackRef.current
		if (!el) return 0
		const r = el.getBoundingClientRect()
		return Math.max(0, Math.min(255, Math.round(((clientX - r.left) / Math.max(1, r.width)) * 255)))
	}

	const applyDrag = (handle: 'min' | 'minF' | 'maxF' | 'max', v: number, altSplit: boolean) => {
		if (handle === 'min') {
			if (altSplit) {
				onChange({ min: Math.min(v, minFeather), minFeather, maxFeather, max })
			} else {
				const spread = minFeather - min
				const nMin = Math.min(v, maxFeather)
				const nMinF = Math.min(maxFeather, nMin + spread)
				onChange({ min: nMin, minFeather: nMinF, maxFeather, max })
			}
		} else if (handle === 'minF') {
			onChange({ min, minFeather: Math.max(min, Math.min(v, maxFeather)), maxFeather, max })
		} else if (handle === 'maxF') {
			onChange({ min, minFeather, maxFeather: Math.max(minFeather, Math.min(v, max)), max })
		} else {
			if (altSplit) {
				onChange({ min, minFeather, maxFeather, max: Math.max(v, maxFeather) })
			} else {
				const spread = max - maxFeather
				const nMax = Math.max(v, minFeather)
				const nMaxF = Math.max(minFeather, nMax - spread)
				onChange({ min, minFeather, maxFeather: nMaxF, max: nMax })
			}
		}
	}

	const lowLabel = min === minFeather ? `${min}` : `${min}/${minFeather}`
	const highLabel = max === maxFeather ? `${max}` : `${maxFeather}/${max}`

	return (
		<div className="space-y-1">
			<div className="flex items-center justify-between text-[10px]">
				<span className="text-ink-muted font-medium">{title}</span>
				<span className="font-mono-num text-ink-faint">
					{lowLabel} – {highLabel}
				</span>
			</div>
			<div
				ref={trackRef}
				className="border-border-subtle relative mx-2 mt-1 mb-2.5 h-3.5 rounded border select-none"
				style={{ background: CHANNEL_GRADIENT[channel] }}
				onPointerMove={(e) => {
					if (!dragHandle || e.buttons !== 1) return
					applyDrag(dragHandle, clientToVal(e.clientX), e.altKey)
				}}
				onPointerUp={() => setDragHandle(null)}
			>
				{(
					[
						{
							id: 'min',
							val: min,
							bg: '#1c1613',
							border: '#f4efe8',
							z: 4
						},
						{
							id: 'minF',
							val: minFeather,
							bg: '#4b3f38',
							border: '#f4efe8',
							z: 3
						},
						{
							id: 'maxF',
							val: maxFeather,
							bg: '#ded6cb',
							border: '#1c1613',
							z: 3
						},
						{
							id: 'max',
							val: max,
							bg: '#f9f6f1',
							border: '#1c1613',
							z: 4
						}
					] as const
				).map((h) => (
					<button
						key={h.id}
						type="button"
						aria-label={`${title} ${h.id}`}
						title={tr('Drag · Alt+Drag to split feather')}
						style={{
							left: `${(h.val / 255) * 100}%`,
							zIndex: h.z,
							backgroundColor: h.bg,
							borderColor: h.border
						}}
						onPointerDown={(e) => {
							e.stopPropagation()
							trackRef.current?.setPointerCapture(e.pointerId)
							setDragHandle(h.id)
						}}
						className="absolute top-[calc(100%-3px)] h-3 w-2.5 min-w-0 -translate-x-1/2 cursor-ew-resize rounded-[2px] border-2 p-0 shadow-sm transition-transform hover:scale-110"
					/>
				))}
			</div>
		</div>
	)
}

export function BlendIfSliders({
	blendOptions,
	onChange
}: {
	blendOptions?: LayerBlendOptions
	onChange: (patch: Partial<LayerBlendOptions>) => void
}) {
	const tr = useTr()
	const [channel, setChannel] = useState<ChannelId>('gray')
	const bi = blendOptions?.blendIf ?? { gray: { ...DEFAULT_BLEND_IF_RANGE } }
	const activeRange: BlendIfRange = normalizeBlendIfRange(bi[channel])

	const commitRange = (next: BlendIfRange) => {
		onChange({
			blendIf: {
				...bi,
				gray: bi.gray ?? { ...DEFAULT_BLEND_IF_RANGE },
				[channel]: next
			}
		})
	}

	return (
		<div className="space-y-2.5 pt-1">
			<div className="flex items-center justify-between gap-2">
				<span className="text-ink-muted text-[10px] font-semibold uppercase">{tr('Blend If')}</span>
				<div className="flex items-center gap-1">
					<select
						aria-label={tr('Blend If channel')}
						value={channel}
						onChange={(e) => setChannel(e.target.value as ChannelId)}
						className="ds-select h-5 text-[10px]"
					>
						<option value="gray">{tr('Gray')}</option>
						<option value="red">{tr('Red')}</option>
						<option value="green">{tr('Green')}</option>
						<option value="blue">{tr('Blue')}</option>
					</select>
					<button
						type="button"
						title={tr('Reset Blend If channel')}
						onClick={() => commitRange({ ...DEFAULT_BLEND_IF_RANGE })}
						className="hover:bg-hover text-ink-muted hover:text-ink flex h-5 w-5 items-center justify-center rounded"
					>
						<RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
					</button>
				</div>
			</div>

			<DualRangeBar
				title={tr('This Layer')}
				channel={channel}
				min={activeRange.srcMin}
				minFeather={activeRange.srcMinFeather}
				maxFeather={activeRange.srcMaxFeather}
				max={activeRange.srcMax}
				onChange={(p) =>
					commitRange({
						...activeRange,
						srcMin: p.min,
						srcMinFeather: p.minFeather,
						srcMaxFeather: p.maxFeather,
						srcMax: p.max
					})
				}
			/>

			<DualRangeBar
				title={tr('Underlying Layer')}
				channel={channel}
				min={activeRange.dstMin}
				minFeather={activeRange.dstMinFeather}
				maxFeather={activeRange.dstMaxFeather}
				max={activeRange.dstMax}
				onChange={(p) =>
					commitRange({
						...activeRange,
						dstMin: p.min,
						dstMinFeather: p.minFeather,
						dstMaxFeather: p.maxFeather,
						dstMax: p.max
					})
				}
			/>
		</div>
	)
}
