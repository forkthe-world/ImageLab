// Fusion 360-Style Duotone Studio Micro-Icons
// --------------------------------------------
// Description: Crisp, pixel-aligned vector icons for tools, workspace modes, lighting mood spheres,
// inspection channels, and parametric history timeline tiles (Zero Purple Invariant).

import { BoxSelect, CircleDashed, Crop, Lasso } from 'lucide-react'
import type {
	HistoryOpKind,
	SelectionShape,
	ToolId,
	ViewChannel,
	WorkspaceMode
} from '../../lib/types'

export type RelightPresetId = 'studio' | 'golden' | 'cyber' | 'noir' | 'flat'

export const HISTORY_OP_ACCENT: Record<HistoryOpKind, 'accent' | 'neutral'> = {
	create: 'neutral',
	'ai-generate': 'accent',
	'ai-explode': 'accent',
	'ai-edit': 'accent',
	'ai-cutout': 'accent',
	'ai-perception': 'accent',
	'ai-upscale': 'accent',
	layer: 'neutral',
	mask: 'neutral',
	relight: 'accent',
	text: 'neutral',
	import: 'neutral'
}

export function AtelierIconImg({
	name,
	className = 'h-4 w-4'
}: {
	name: string
	className?: string
}) {
	return (
		<img
			src={`/icons/atelier/${name}.png`}
			srcSet={`/icons/atelier/${name}@32.png 1x, /icons/atelier/${name}.png 2x`}
			alt=""
			draggable={false}
			decoding="async"
			aria-hidden="true"
			className={`pointer-events-none object-contain select-none ${className}`}
		/>
	)
}

export function MarqueeShapeIcon({
	shape,
	className = 'h-5 w-5'
}: {
	shape: SelectionShape
	className?: string
}) {
	if (shape === 'ellipse') return <CircleDashed className={className} aria-hidden="true" />
	if (shape === 'lasso') return <Lasso className={className} aria-hidden="true" />
	return <BoxSelect className={className} aria-hidden="true" />
}

export function ToolIcon({ tool, className = 'h-5 w-5' }: { tool: ToolId; className?: string }) {
	if (tool === 'marquee') {
		return <BoxSelect className={className} aria-hidden="true" />
	}
	if (tool === 'crop') {
		return <Crop className={className} aria-hidden="true" />
	}
	return <AtelierIconImg name={tool} className={className} />
}

export function ModeIcon({
	mode,
	className = 'h-4 w-4'
}: {
	mode: WorkspaceMode
	className?: string
}) {
	return <AtelierIconImg name={mode} className={className} />
}

export function PresetSphereIcon({
	preset,
	className = 'h-4 w-4'
}: {
	preset: RelightPresetId
	className?: string
}) {
	return <AtelierIconImg name={`preset-${preset}`} className={className} />
}

const CHANNEL_ICON_NAME: Record<ViewChannel, string> = {
	composite: 'compose',
	alpha: 'channel-albedo',
	albedo: 'channel-albedo',
	normals: 'ai-perception',
	depth: 'channel-depth',
	mask: 'mask',
	segmentation: 'channel-seg'
}

export function ChannelIcon({
	channel,
	className = 'h-3.5 w-3.5'
}: {
	channel: ViewChannel
	className?: string
}) {
	return <AtelierIconImg name={CHANNEL_ICON_NAME[channel]} className={className} />
}

const HISTORY_ICON_NAME: Record<HistoryOpKind, string> = {
	create: 'create',
	'ai-generate': 'generate',
	'ai-explode': 'ai-explode',
	'ai-edit': 'ai-edit',
	'ai-cutout': 'cutout',
	'ai-perception': 'ai-perception',
	'ai-upscale': 'ai-upscale',
	layer: 'compose',
	mask: 'mask',
	relight: 'relight',
	text: 'text',
	import: 'import'
}

export function HistoryOpIcon({
	kind,
	className = 'h-4 w-4'
}: {
	kind: HistoryOpKind
	className?: string
}) {
	return <AtelierIconImg name={HISTORY_ICON_NAME[kind]} className={className} />
}
