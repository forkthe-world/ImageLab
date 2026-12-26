// Fusion 360-Style Duotone Studio Micro-Icons
// --------------------------------------------
// Description: Crisp, pixel-aligned vector icons for tools, workspace modes, lighting mood spheres,
// inspection channels, and parametric history timeline tiles (Zero Purple Invariant).

import {
	AlignCenterHorizontal,
	Contrast,
	Copy,
	Eraser,
	Grid,
	Hand,
	Heading,
	History,
	Layers,
	Maximize2,
	MousePointer2,
	Pencil,
	Pipette,
	Scan,
	Scaling,
	Scissors,
	Search,
	Shapes,
	SlidersHorizontal,
	Sparkles,
	SplitSquareHorizontal,
	Trash2,
	Type,
	UserCheck,
	ZoomIn,
	ZoomOut
} from 'lucide-react'
import { useSyncExternalStore } from 'react'
import type {
	HistoryOpKind,
	ProceduralFeatureKind,
	SelectionShape,
	ToolId,
	ViewChannel,
	WorkspaceMode
} from '../../lib/types'
import { useStudioStore } from '../../store/studioStore'
import type { ToolSubIconId } from './toolVariants'

const LIGHT_ICON_PASSTHROUGH = new Set(['fill'])

function subscribeSystemDark(onChange: () => void): () => void {
	if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
		return () => {}
	}
	const mq = window.matchMedia('(prefers-color-scheme: dark)')
	mq.addEventListener('change', onChange)
	return () => mq.removeEventListener('change', onChange)
}

function getSystemDarkSnapshot(): boolean {
	if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
	return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function useIsEffectiveDarkTheme(): boolean {
	const colorScheme = useStudioStore((s) => s.settings.colorScheme)
	const sysDark = useSyncExternalStore(subscribeSystemDark, getSystemDarkSnapshot, () => false)
	return colorScheme === 'dark' || (colorScheme === 'system' && sysDark)
}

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
	const isDark = useIsEffectiveDarkTheme()
	const useLightVariant =
		!isDark && !name.startsWith('preset-') && !LIGHT_ICON_PASSTHROUGH.has(name)
	const dir = useLightVariant ? '/icons/atelier/light' : '/icons/atelier'
	return (
		<img
			src={`${dir}/${name}.png`}
			srcSet={`${dir}/${name}@32.png 1x, ${dir}/${name}.png 2x`}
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
	if (shape === 'ellipse') return <AtelierIconImg name="marquee-ellipse" className={className} />
	if (shape === 'lasso') return <AtelierIconImg name="lasso" className={className} />
	if (shape === 'poly-lasso') {
		return (
			<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
				<path
					d="M4.5 5.5L15 3.5L16.5 11.5L10.5 16.5L3.5 13Z"
					stroke="currentColor"
					strokeWidth="1.5"
					strokeLinejoin="round"
					strokeDasharray="2.5 2"
				/>
				<circle cx="4.5" cy="5.5" r="2" fill="var(--ds-accent)" />
				<circle cx="15" cy="3.5" r="1.4" fill="currentColor" />
				<circle cx="16.5" cy="11.5" r="1.4" fill="currentColor" />
				<circle cx="10.5" cy="16.5" r="1.4" fill="currentColor" />
				<circle cx="3.5" cy="13" r="1.4" fill="currentColor" />
			</svg>
		)
	}
	if (shape === 'magnetic-lasso') {
		return (
			<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
				<path
					d="M4 11.5C3.5 6.8 7 3.8 11.5 4.2C15.5 4.6 17 8 15.2 11.5C13.6 14.5 8.5 15.5 5.8 13.8"
					stroke="currentColor"
					strokeWidth="1.5"
					strokeLinecap="round"
				/>
				<path
					d="M12.5 13v2.4a2.2 2.2 0 004.4 0V13"
					stroke="var(--ds-accent)"
					strokeWidth="1.65"
					strokeLinecap="round"
				/>
				<circle cx="4" cy="11.5" r="1.7" fill="var(--ds-accent)" />
			</svg>
		)
	}
	if (shape === 'smart-object') {
		return <AtelierIconImg name="smart-select" className={className} />
	}
	if (shape === 'smart-brush') {
		return (
			<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
				<circle
					cx="9"
					cy="11"
					r="5.5"
					stroke="currentColor"
					strokeWidth="1.45"
					strokeDasharray="2.6 2"
				/>
				<path
					d="M12.5 7.5l4-4M14 3.5h2.5V6"
					stroke="var(--ds-accent)"
					strokeWidth="1.5"
					strokeLinecap="round"
					strokeLinejoin="round"
				/>
				<circle cx="9" cy="11" r="1.8" fill="var(--ds-accent)" />
			</svg>
		)
	}
	if (shape === 'smart-wand') {
		return <AtelierIconImg name="ai-edit" className={className} />
	}
	if (shape === 'smart-range') {
		return <SlidersHorizontal className={className} strokeWidth={1.7} aria-hidden="true" />
	}
	return <AtelierIconImg name="marquee" className={className} />
}

export function ToolIcon({ tool, className = 'h-5 w-5' }: { tool: ToolId; className?: string }) {
	if (tool === 'eraser') {
		return <AtelierIconImg name="mask-eraser" className={className} />
	}
	if (tool === 'pen') {
		return <AtelierIconImg name="doodle" className={className} />
	}
	if (tool === 'shape-builder') {
		return <ToolSubIcon icon="shape-builder" className={className} />
	}
	if (tool === 'width') {
		return <ToolSubIcon icon="width-tool" className={className} />
	}
	if (tool === 'blend') {
		return <ToolSubIcon icon="blend-tool" className={className} />
	}
	if (tool === 'mesh') {
		return <ToolSubIcon icon="mesh-tool" className={className} />
	}
	if (tool === 'live-paint') {
		return <ToolSubIcon icon="live-paint" className={className} />
	}
	if (tool === 'intertwine') {
		return <ToolSubIcon icon="intertwine" className={className} />
	}
	if (tool === 'touch-type') {
		return <ToolSubIcon icon="touch-type" className={className} />
	}
	if (tool === 'symbol-sprayer') {
		return <ToolSubIcon icon="symbol-sprayer" className={className} />
	}
	if (tool === 'artboard') {
		return <ToolSubIcon icon="artboard" className={className} />
	}
	if (tool === 'perspective-grid') {
		return <ToolSubIcon icon="perspective-grid" className={className} />
	}
	if (tool === 'graph') {
		return <ToolSubIcon icon="graph-column" className={className} />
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

type SemanticHistoryGlyph =
	| 'create'
	| 'import'
	| 'ai'
	| 'relight'
	| 'text'
	| 'mask'
	| 'shape'
	| 'path'
	| 'move'
	| 'resize'
	| 'rotate'
	| 'paint'
	| 'fill'
	| 'color'
	| 'fx'
	| 'crop'
	| 'smart'
	| 'duplicate'
	| 'group'
	| 'delete'
	| 'layer'

function resolveHistoryGlyph(
	kind: HistoryOpKind,
	label?: string,
	featureKind?: ProceduralFeatureKind
): SemanticHistoryGlyph {
	if (kind.startsWith('ai-') || featureKind === 'ai-checkpoint') return 'ai'
	if (kind === 'relight' || featureKind === 'relight-3d' || featureKind === 'post-fx')
		return 'relight'
	if (kind === 'text' || featureKind === 'text-edit') return 'text'
	if (kind === 'mask' || featureKind === 'mask-edit') return 'mask'
	if (kind === 'create' || featureKind === 'base-canvas') return 'create'
	if (kind === 'import') return 'import'

	const l = (label ?? '').toLowerCase()
	if (l.includes('smart') || l.includes('unpack')) return 'smart'
	if (l.includes('delete') || l.includes('remove') || featureKind === 'layer-delete')
		return 'delete'
	if (l.includes('duplicate')) return 'duplicate'
	if (l.includes('group') || l.includes('ungroup')) return 'group'
	if (l.includes('crop') || l.includes('resize canvas') || featureKind === 'canvas-crop')
		return 'crop'
	if (l.includes('rotate') || l.includes('flip')) return 'rotate'
	if (l.includes('resize') || l.includes('scale') || l.includes('fit') || l.includes('transform'))
		return 'resize'
	if (l.includes('move') || l.includes('nudge') || l.includes('center') || l.includes('align'))
		return 'move'
	if (l.includes('path') || l.includes('node') || l.includes('anchor') || l.includes('vectorize'))
		return 'path'
	if (
		l.includes('shape') ||
		l.includes('procedural') ||
		featureKind === 'vector-edit' ||
		featureKind === 'procedural-edit'
	)
		return 'shape'
	if (
		l.includes('gradient') ||
		l.includes('bucket') ||
		l.includes('pattern') ||
		l.includes('fill') ||
		featureKind === 'gradient-edit' ||
		featureKind === 'pattern-edit'
	)
		return 'fill'
	if (
		l.includes('paint') ||
		l.includes('brush') ||
		l.includes('erase') ||
		l.includes('heal') ||
		l.includes('clone') ||
		l.includes('dodge') ||
		l.includes('burn') ||
		featureKind === 'raster-stroke'
	)
		return 'paint'
	if (
		l.includes('adjust') ||
		l.includes('darkroom') ||
		l.includes('wheel') ||
		l.includes('curve') ||
		l.includes('color') ||
		l.includes('tone') ||
		l.includes('grade') ||
		featureKind === 'tone-grade' ||
		featureKind === 'darkroom-grade'
	)
		return 'color'
	if (
		l.includes('shadow') ||
		l.includes('glow') ||
		l.includes('blur') ||
		l.includes('fx') ||
		featureKind === 'layer-fx'
	)
		return 'fx'
	if (featureKind === 'transform') return 'resize'
	return 'layer'
}

export function HistoryOpIcon({
	kind,
	label,
	featureKind,
	className = 'h-4 w-4'
}: {
	kind: HistoryOpKind
	label?: string
	featureKind?: ProceduralFeatureKind
	className?: string
}) {
	const glyph = resolveHistoryGlyph(kind, label, featureKind)
	const accent = 'var(--ds-accent)'

	switch (glyph) {
		case 'create':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<rect
						x="2.5"
						y="2.5"
						width="11"
						height="11"
						rx="2"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
					<path d="M8 5.2v5.6M5.2 8h5.6" stroke={accent} strokeWidth="1.45" strokeLinecap="round" />
				</svg>
			)
		case 'import':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<rect
						x="2"
						y="3"
						width="12"
						height="10"
						rx="1.6"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
					<path
						d="M3.5 11.2l3-3.2 2.2 2 1.8-1.6 2 2.8"
						stroke={accent}
						strokeWidth="1.35"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<circle cx="5.8" cy="6" r="1" fill={accent} />
				</svg>
			)
		case 'ai':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M8 1.8l1.4 3.8L13.2 7l-3.8 1.4L8 12.2 6.6 8.4 2.8 7l3.8-1.4L8 1.8Z"
						fill={accent}
						fillOpacity="0.22"
						stroke={accent}
						strokeWidth="1.3"
						strokeLinejoin="round"
					/>
					<circle cx="12.5" cy="12.5" r="1.2" fill="currentColor" />
				</svg>
			)
		case 'relight':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<circle cx="8" cy="8" r="2.7" fill={accent} />
					<path
						d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1"
						stroke="currentColor"
						strokeWidth="1.3"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'text':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M3.2 4.2V3h9.6v1.2M8 3v9.8M5.8 12.8h4.4"
						stroke="currentColor"
						strokeWidth="1.45"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<line
						x1="5.8"
						y1="12.8"
						x2="10.2"
						y2="12.8"
						stroke={accent}
						strokeWidth="1.6"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'mask':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<rect
						x="2"
						y="3"
						width="12"
						height="10"
						rx="1.5"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
					<circle cx="8" cy="8" r="2.6" fill={accent} />
				</svg>
			)
		case 'shape':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<rect
						x="2.5"
						y="3.5"
						width="11"
						height="9"
						rx="2.4"
						fill={accent}
						fillOpacity="0.2"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
					<rect x="11.2" y="10.2" width="2.8" height="2.8" rx="0.6" fill={accent} />
				</svg>
			)
		case 'path':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M3 12.5C3.5 6.5 12.5 9.5 13 3.5"
						stroke="currentColor"
						strokeWidth="1.4"
						strokeLinecap="round"
					/>
					<rect x="1.8" y="11.2" width="2.6" height="2.6" rx="0.5" fill={accent} />
					<rect x="11.6" y="2.2" width="2.6" height="2.6" rx="0.5" fill={accent} />
				</svg>
			)
		case 'move':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M8 2.2v11.6M2.2 8h11.6"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinecap="round"
					/>
					<path
						d="M6.2 4L8 2.2 9.8 4M6.2 12L8 13.8 9.8 12M4 6.2L2.2 8 4 9.8M12 6.2L13.8 8 12 9.8"
						stroke="currentColor"
						strokeWidth="1.3"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<circle cx="8" cy="8" r="1.5" fill={accent} />
				</svg>
			)
		case 'resize':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<rect
						x="2.6"
						y="2.6"
						width="10.8"
						height="10.8"
						rx="1.4"
						stroke="currentColor"
						strokeOpacity="0.45"
						strokeWidth="1.2"
					/>
					<path
						d="M5.5 10.5L10.5 5.5M7.4 5.5h3.1v3.1M8.6 10.5H5.5V7.4"
						stroke={accent}
						strokeWidth="1.45"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'rotate':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<rect
						x="3"
						y="7.4"
						width="5.6"
						height="5.6"
						rx="1"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
					<path
						d="M7.5 3.1A4.8 4.8 0 0112.9 8v1.2M11.1 7.6l1.8 1.9 1.7-1.9"
						stroke={accent}
						strokeWidth="1.45"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'paint':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M12.8 2.4L6.7 8.5l1.8 1.8 6.1-6.1-1.8-1.8Z"
						stroke="currentColor"
						strokeWidth="1.3"
						strokeLinejoin="round"
					/>
					<path
						d="M6.4 9.2c-1.5 0-2.4.9-2.7 2.2-.2.8-.9 1.4-1.7 1.4 1.2.9 3.1 1 4.4.1 1-.7 1.5-1.9 1.3-2.9l-1.3-.8Z"
						fill={accent}
					/>
				</svg>
			)
		case 'fill':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<rect
						x="2.5"
						y="2.5"
						width="11"
						height="11"
						rx="1.8"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
					<path
						d="M2.5 11.5L11.5 2.5H12a1.5 1.5 0 011.5 1.5v8a1.5 1.5 0 01-1.5 1.5H4A1.5 1.5 0 012.5 12v-.5Z"
						fill={accent}
						fillOpacity="0.72"
					/>
				</svg>
			)
		case 'color':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<circle cx="8" cy="8" r="5.3" stroke="currentColor" strokeWidth="1.35" />
					<path d="M8 2.7a5.3 5.3 0 010 10.6V2.7Z" fill={accent} />
				</svg>
			)
		case 'fx':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<rect
						x="5"
						y="5"
						width="8"
						height="8"
						rx="1.6"
						fill={accent}
						fillOpacity="0.32"
						stroke={accent}
						strokeWidth="1.2"
					/>
					<rect
						x="2.8"
						y="2.8"
						width="8"
						height="8"
						rx="1.6"
						fill="var(--ds-surface)"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
				</svg>
			)
		case 'crop':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M5 2v9h9"
						stroke="currentColor"
						strokeWidth="1.4"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<path
						d="M2 5h9v9"
						stroke={accent}
						strokeWidth="1.4"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'smart':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M8 2.2L13.2 5.2v5.6L8 13.8 2.8 10.8V5.2L8 2.2Z"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinejoin="round"
					/>
					<path
						d="M2.8 5.2L8 8.2l5.2-3M8 8.2v5.6"
						stroke={accent}
						strokeWidth="1.35"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'duplicate':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<rect
						x="2.5"
						y="5.5"
						width="7.4"
						height="7.4"
						rx="1.2"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
					<path
						d="M6 5.5V4a1.2 1.2 0 011.2-1.2h5.1A1.2 1.2 0 0113.5 4v5.1a1.2 1.2 0 01-1.2 1.2H10"
						stroke={accent}
						strokeWidth="1.35"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'group':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M2.2 4.5a1.2 1.2 0 011.2-1.2h3.1l1.3 1.5h4.8a1.2 1.2 0 011.2 1.2v5.8a1.2 1.2 0 01-1.2 1.2H3.4a1.2 1.2 0 01-1.2-1.2V4.5Z"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinejoin="round"
					/>
					<line
						x1="5"
						y1="8.8"
						x2="11"
						y2="8.8"
						stroke={accent}
						strokeWidth="1.35"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'delete':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M3 4.5h10M6 4.5V3.2a.7.7 0 01.7-.7h2.6a.7.7 0 01.7.7v1.3M4.5 4.5l.6 8.2a1 1 0 001 .9h3.8a1 1 0 001-.9l.6-8.2"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			)
		default:
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M8 2.8L13.5 6 8 9.2 2.5 6 8 2.8Z"
						fill={accent}
						fillOpacity="0.22"
						stroke={accent}
						strokeWidth="1.3"
						strokeLinejoin="round"
					/>
					<path
						d="M2.5 9.6L8 12.8l5.5-3.2"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			)
	}
}

export function ToolSubIcon({
	icon,
	swatchColor,
	className = 'h-4 w-4'
}: {
	icon: ToolSubIconId
	swatchColor?: string
	className?: string
}) {
	switch (icon) {
		case 'move':
			return <MousePointer2 className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'direct-select':
			return <ToolIcon tool="direct-select" className={className} />
		case 'center-layer':
			return <AlignCenterHorizontal className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'fit-canvas':
			return <Maximize2 className={className} strokeWidth={1.7} aria-hidden="true" />

		case 'marquee-rect':
			return <MarqueeShapeIcon shape="rect" className={className} />
		case 'marquee-ellipse':
			return <MarqueeShapeIcon shape="ellipse" className={className} />
		case 'marquee-lasso':
			return <MarqueeShapeIcon shape="lasso" className={className} />
		case 'marquee-poly-lasso':
			return <MarqueeShapeIcon shape="poly-lasso" className={className} />
		case 'marquee-magnetic-lasso':
			return <MarqueeShapeIcon shape="magnetic-lasso" className={className} />
		case 'marquee-smart-object':
			return <MarqueeShapeIcon shape="smart-object" className={className} />
		case 'marquee-smart-brush':
			return <MarqueeShapeIcon shape="smart-brush" className={className} />
		case 'marquee-smart-wand':
			return <MarqueeShapeIcon shape="smart-wand" className={className} />
		case 'marquee-smart-range':
			return <MarqueeShapeIcon shape="smart-range" className={className} />
		case 'select-subject':
			return <UserCheck className={className} strokeWidth={1.7} aria-hidden="true" />

		case 'crop-free':
			return <AtelierIconImg name="crop" className={className} />
		case 'ratio-square':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="4"
						y="4"
						width="12"
						height="12"
						rx="1.5"
						stroke="currentColor"
						strokeWidth="1.5"
					/>
					<path
						d="M4 7.5V4h3.5M16 12.5V16h-3.5"
						stroke="var(--ds-accent)"
						strokeWidth="1.8"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'ratio-portrait':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="5.5"
						y="2.5"
						width="9"
						height="15"
						rx="1.5"
						stroke="currentColor"
						strokeWidth="1.5"
					/>
					<path
						d="M5.5 6V2.5H9M14.5 14v3.5H11"
						stroke="var(--ds-accent)"
						strokeWidth="1.8"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'ratio-landscape':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="2.5"
						y="5.5"
						width="15"
						height="9"
						rx="1.5"
						stroke="currentColor"
						strokeWidth="1.5"
					/>
					<path
						d="M2.5 9V5.5H6M17.5 11v3.5H14"
						stroke="var(--ds-accent)"
						strokeWidth="1.8"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'crop-trim':
			return <Scan className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'canvas-resize':
			return <Scaling className={className} strokeWidth={1.7} aria-hidden="true" />

		case 'hand-pan':
			return <Hand className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'zoom-tool':
			return <Search className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'zoom-in':
			return <ZoomIn className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'zoom-out':
			return <ZoomOut className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'zoom-100':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="2.5"
						y="4"
						width="15"
						height="12"
						rx="2"
						stroke="currentColor"
						strokeWidth="1.4"
					/>
					<path
						d="M6.5 7.5v5M13.5 7.5v5"
						stroke="currentColor"
						strokeWidth="1.6"
						strokeLinecap="round"
					/>
					<circle cx="10" cy="8.5" r="0.9" fill="var(--ds-accent)" />
					<circle cx="10" cy="11.5" r="0.9" fill="var(--ds-accent)" />
				</svg>
			)

		case 'brush-round':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<circle
						cx="10"
						cy="10"
						r="6.5"
						stroke="currentColor"
						strokeWidth="1.3"
						strokeOpacity="0.45"
					/>
					<circle cx="10" cy="10" r="3.6" fill="currentColor" />
				</svg>
			)
		case 'fill-linear':
			return <AtelierIconImg name="fill" className={className} />
		case 'fill-radial':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<circle
						cx="10"
						cy="10"
						r="7"
						stroke="currentColor"
						strokeWidth="1.3"
						strokeOpacity="0.45"
					/>
					<circle cx="10" cy="10" r="4.2" stroke="var(--ds-accent)" strokeWidth="1.4" />
					<circle cx="10" cy="10" r="1.8" fill="var(--ds-accent)" />
				</svg>
			)
		case 'fill-conic':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.4" />
					<path d="M10 10V3A7 7 0 0117 10H10Z" fill="var(--ds-accent)" fillOpacity="0.7" />
					<circle cx="10" cy="10" r="1.5" fill="currentColor" />
				</svg>
			)
		case 'fill-bucket':
			return <AtelierIconImg name="paint-bucket" className={className} />
		case 'brush-calligraphy':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<ellipse
						cx="10"
						cy="10"
						rx="7"
						ry="2.5"
						transform="rotate(-35 10 10)"
						fill="currentColor"
					/>
					<path
						d="M4.5 15.5c2.2-.8 4.4-2.2 6.8-4.5"
						stroke="var(--ds-accent)"
						strokeWidth="1.4"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'brush-bristle':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M3.5 13.5c3.5-3.2 7.2-5.4 12-7M4.5 16c3.5-3 7-5 11.5-6.2M3 10.5c3-2.8 6.4-4.8 10.5-6.2"
						stroke="currentColor"
						strokeWidth="1.45"
						strokeLinecap="round"
					/>
					<path
						d="M7 15.8c2.6-2 5.4-3.4 9.2-4.2"
						stroke="var(--ds-accent)"
						strokeWidth="1.3"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'brush-spray':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<circle cx="10" cy="10" r="1.7" fill="var(--ds-accent)" />
					<circle cx="6.2" cy="8" r="1.15" fill="currentColor" />
					<circle cx="13.8" cy="7.5" r="1.1" fill="currentColor" />
					<circle cx="7.4" cy="13.4" r="1.2" fill="currentColor" />
					<circle cx="13.2" cy="13.2" r="1.1" fill="currentColor" />
					<circle cx="10" cy="5" r="0.95" fill="currentColor" opacity="0.7" />
					<circle cx="10.4" cy="15.2" r="0.9" fill="currentColor" opacity="0.7" />
					<circle cx="4.4" cy="11.2" r="0.85" fill="currentColor" opacity="0.65" />
					<circle cx="15.8" cy="10.4" r="0.85" fill="currentColor" opacity="0.65" />
				</svg>
			)
		case 'brush-charcoal':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M4 14.5l10.2-10.2 2 2L6 16.5l-2.8.8.8-2.8z"
						stroke="currentColor"
						strokeWidth="1.45"
						strokeLinejoin="round"
					/>
					<circle cx="9.5" cy="15.5" r="0.95" fill="var(--ds-accent)" />
					<circle cx="13" cy="14" r="0.85" fill="currentColor" opacity="0.7" />
					<circle cx="15.5" cy="16" r="0.8" fill="currentColor" opacity="0.55" />
				</svg>
			)

		case 'mask-ai':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect x="3" y="4" width="14" height="12" rx="2" stroke="currentColor" strokeWidth="1.5" />
					<circle cx="9.5" cy="10" r="3" fill="var(--ds-accent)" fillOpacity="0.85" />
					<path
						d="M15.2 2.2v3M13.7 3.7h3"
						stroke="var(--ds-accent)"
						strokeWidth="1.4"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'mask-opacity':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect x="3" y="4" width="14" height="12" rx="2" stroke="currentColor" strokeWidth="1.5" />
					<circle cx="10" cy="10" r="3.2" fill="currentColor" />
				</svg>
			)
		case 'mask-invert':
			return <Contrast className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'eraser-opacity':
			return <Eraser className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'eraser-ai':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M4.2 13.4l5.9-5.9a1.8 1.8 0 012.5 0l3.2 3.2a1.8 1.8 0 010 2.5l-2.6 2.6H6.6l-2.4-2.4z"
						stroke="currentColor"
						strokeWidth="1.45"
						strokeLinejoin="round"
					/>
					<path
						d="M10.5 15.8h6"
						stroke="var(--ds-accent)"
						strokeWidth="1.6"
						strokeLinecap="round"
						strokeDasharray="1.8 2"
					/>
				</svg>
			)

		case 'doodle-ink':
			return <Pencil className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'clear-overlay':
			return <Trash2 className={className} strokeWidth={1.7} aria-hidden="true" />

		case 'shape-rect':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect x="3.5" y="4.5" width="13" height="11" stroke="currentColor" strokeWidth="1.6" />
				</svg>
			)
		case 'shape-rounded-rect':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="3.5"
						y="4.5"
						width="13"
						height="11"
						rx="3.2"
						stroke="currentColor"
						strokeWidth="1.6"
					/>
				</svg>
			)
		case 'shape-ellipse':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<ellipse cx="10" cy="10" rx="6.5" ry="5.5" stroke="currentColor" strokeWidth="1.6" />
				</svg>
			)
		case 'shape-polygon':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<polygon
						points="10,3 16,6.5 16,13.5 10,17 4,13.5 4,6.5"
						stroke="currentColor"
						strokeWidth="1.6"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'shape-star':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<polygon
						points="10,2.8 12.1,7.3 17,7.9 13.4,11.3 14.3,16.2 10,13.8 5.7,16.2 6.6,11.3 3,7.9 7.9,7.3"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'shape-line':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<line
						x1="4.5"
						y1="15.5"
						x2="15.5"
						y2="4.5"
						stroke="currentColor"
						strokeWidth="1.6"
						strokeLinecap="round"
					/>
					<circle cx="4.5" cy="15.5" r="1.6" fill="var(--ds-accent)" />
					<circle cx="15.5" cy="4.5" r="1.6" fill="var(--ds-accent)" />
				</svg>
			)
		case 'shape-arrow':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M4.5 15.5L15.5 4.5M9.5 4.5h6v6"
						stroke="currentColor"
						strokeWidth="1.6"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'procedural-studio':
			return <Shapes className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'pattern-studio':
			return <Grid className={className} strokeWidth={1.7} aria-hidden="true" />

		case 'cutout-tool':
			return <Scissors className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'ai-cutout':
			return <Sparkles className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'ai-explode':
			return <Layers className={className} strokeWidth={1.7} aria-hidden="true" />

		case 'text-type':
			return <Type className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'text-heading':
			return <Heading className={className} strokeWidth={1.7} aria-hidden="true" />

		case 'light-point':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<circle cx="10" cy="10" r="3" fill="var(--ds-accent)" />
					<path
						d="M10 3v2M10 15v2M3 10h2M15 10h2M5.1 5.1l1.4 1.4M13.5 13.5l1.4 1.4M14.9 5.1l-1.4 1.4M6.5 13.5l-1.4 1.4"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'light-directional':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M4 6.5l8.5 8.5M12.5 11.5V15H9M7.5 3.5l8.5 8.5M16 8.5V12h-3.5"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<circle cx="4" cy="6.5" r="1.2" fill="var(--ds-accent)" />
					<circle cx="7.5" cy="3.5" r="1.2" fill="var(--ds-accent)" />
				</svg>
			)
		case 'light-rim':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<circle cx="10" cy="10" r="5.5" stroke="currentColor" strokeWidth="1.4" opacity="0.5" />
					<path
						d="M12.8 5.2a5.5 5.5 0 010 9.6"
						stroke="var(--ds-accent)"
						strokeWidth="2.1"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'light-add':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<circle cx="8.5" cy="10" r="3.4" stroke="currentColor" strokeWidth="1.5" />
					<path
						d="M15 5.5v5M12.5 8h5"
						stroke="var(--ds-accent)"
						strokeWidth="1.7"
						strokeLinecap="round"
					/>
				</svg>
			)

		case 'eyedropper':
			return <Pipette className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'swatch-brush':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<circle
						cx="10"
						cy="10"
						r="5.5"
						fill={swatchColor ?? 'var(--ds-accent)'}
						stroke="currentColor"
						strokeWidth="1.4"
					/>
				</svg>
			)
		case 'swatch-shape':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="4.5"
						y="4.5"
						width="11"
						height="11"
						rx="2"
						fill={swatchColor ?? 'var(--ds-accent)'}
						stroke="currentColor"
						strokeWidth="1.4"
					/>
				</svg>
			)
		case 'copy':
			return <Copy className={className} strokeWidth={1.7} aria-hidden="true" />

		case 'wipe-relight':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<circle cx="10" cy="10" r="5.5" stroke="currentColor" strokeWidth="1.4" />
					<path d="M10 4.5a5.5 5.5 0 010 11V4.5z" fill="var(--ds-accent)" fillOpacity="0.85" />
					<line
						x1="10"
						y1="2.5"
						x2="10"
						y2="17.5"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'wipe-history':
			return <History className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'wipe-toggle':
			return <SplitSquareHorizontal className={className} strokeWidth={1.7} aria-hidden="true" />

		case 'eraser-pixel':
			return <Eraser className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'pen-tool':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M14.5 3.5L16.5 5.5L11.5 13.5L4 16L6.5 8.5L14.5 3.5Z"
						stroke="currentColor"
						strokeWidth="1.45"
						strokeLinejoin="round"
					/>
					<circle cx="9.2" cy="10.8" r="1.3" fill="var(--ds-accent)" />
				</svg>
			)
		case 'pen-curvature':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M3.5 15C4.5 6.5 15.5 6.5 16.5 15"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinecap="round"
					/>
					<circle cx="10" cy="8.6" r="2" fill="var(--ds-accent)" />
					<circle cx="3.5" cy="15" r="1.4" fill="currentColor" />
					<circle cx="16.5" cy="15" r="1.4" fill="currentColor" />
				</svg>
			)
		case 'pen-pencil':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M13.8 3.6l2.6 2.6-8.6 8.6-3.6 1 1-3.6 8.6-8.6Z"
						stroke="currentColor"
						strokeWidth="1.4"
						strokeLinejoin="round"
					/>
					<path d="M11.6 5.8l2.6 2.6" stroke="var(--ds-accent)" strokeWidth="1.5" />
				</svg>
			)
		case 'pen-smooth':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M3 13.5c2.2-6 4.8-6 7 0s4.8-6 7-7"
						stroke="var(--ds-accent)"
						strokeWidth="1.6"
						strokeLinecap="round"
					/>
					<circle
						cx="10"
						cy="10"
						r="2"
						fill="var(--ds-surface)"
						stroke="currentColor"
						strokeWidth="1.3"
					/>
				</svg>
			)
		case 'pen-eraser':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path d="M3 15.5h5.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
					<path
						d="M12.2 4.4l3.6 3.6-5.2 5.2-3.6-3.6 5.2-5.2Z"
						fill="var(--ds-accent)"
						fillOpacity="0.22"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinejoin="round"
					/>
					<path d="M9.6 7l3.6 3.6" stroke="var(--ds-accent)" strokeWidth="1.4" />
				</svg>
			)
		case 'pen-scissors':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<circle cx="5.6" cy="6.2" r="2.2" stroke="currentColor" strokeWidth="1.35" />
					<circle cx="5.6" cy="13.8" r="2.2" stroke="currentColor" strokeWidth="1.35" />
					<path
						d="M7.5 7.4L16.2 13.5M7.5 12.6L16.2 6.5"
						stroke="var(--ds-accent)"
						strokeWidth="1.45"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'pen-knife':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M15.8 3.6L8.2 11.2l-4.2 5.2 5.8-3.6 7.4-7.4-1.4-1.8Z"
						fill="var(--ds-accent)"
						fillOpacity="0.22"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinejoin="round"
					/>
					<path
						d="M4 16.4l6.2-6.2"
						stroke="var(--ds-accent)"
						strokeWidth="1.5"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'pen-add':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path d="M3 13C7 7 13 7 17 13" stroke="currentColor" strokeWidth="1.4" />
					<rect
						x="8"
						y="6.8"
						width="4"
						height="4"
						fill="var(--ds-surface)"
						stroke="var(--ds-accent)"
						strokeWidth="1.4"
					/>
					<path
						d="M15 3.5v4M13 5.5h4"
						stroke="var(--ds-accent)"
						strokeWidth="1.6"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'pen-delete':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path d="M3 13C7 7 13 7 17 13" stroke="currentColor" strokeWidth="1.4" />
					<rect
						x="8"
						y="6.8"
						width="4"
						height="4"
						fill="var(--ds-surface)"
						stroke="currentColor"
						strokeWidth="1.4"
					/>
					<path d="M13 5.5h4" stroke="var(--ds-accent)" strokeWidth="1.6" strokeLinecap="round" />
				</svg>
			)
		case 'pen-convert':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M4 15.5L10 5L16 15.5"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<circle cx="10" cy="5" r="1.8" fill="var(--ds-accent)" />
				</svg>
			)
		case 'bool-unite':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M3.5 3.5h8v4h5v9h-9v-5h-4v-8z"
						fill="var(--ds-accent)"
						fillOpacity="0.25"
						stroke="var(--ds-accent)"
						strokeWidth="1.45"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'bool-subtract':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="3.5"
						y="3.5"
						width="8.5"
						height="8.5"
						fill="var(--ds-accent)"
						fillOpacity="0.25"
						stroke="currentColor"
						strokeWidth="1.4"
					/>
					<rect
						x="8"
						y="8"
						width="8.5"
						height="8.5"
						fill="var(--ds-surface)"
						stroke="var(--ds-accent)"
						strokeWidth="1.4"
						strokeDasharray="2 1.5"
					/>
				</svg>
			)
		case 'bool-intersect':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="3.5"
						y="3.5"
						width="8.5"
						height="8.5"
						stroke="currentColor"
						strokeWidth="1.3"
						opacity="0.55"
					/>
					<rect
						x="8"
						y="8"
						width="8.5"
						height="8.5"
						stroke="currentColor"
						strokeWidth="1.3"
						opacity="0.55"
					/>
					<rect
						x="8"
						y="8"
						width="4"
						height="4"
						fill="var(--ds-accent)"
						stroke="var(--ds-accent)"
						strokeWidth="1.2"
					/>
				</svg>
			)
		case 'bool-divide':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect x="3.2" y="3.2" width="8.6" height="8.6" stroke="currentColor" strokeWidth="1.35" />
					<rect x="8.2" y="8.2" width="8.6" height="8.6" stroke="currentColor" strokeWidth="1.35" />
					<rect
						x="8.2"
						y="8.2"
						width="3.6"
						height="3.6"
						fill="var(--ds-accent)"
						fillOpacity="0.4"
					/>
				</svg>
			)
		case 'bool-trim':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M3.5 3.5h8.5v4.5H8v4H3.5v-8.5Z"
						fill="var(--ds-accent)"
						fillOpacity="0.22"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
					<rect x="8" y="8" width="8.5" height="8.5" stroke="var(--ds-accent)" strokeWidth="1.4" />
				</svg>
			)
		case 'bool-merge':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M3.5 3.5h8.5v4.5h4.5v8.5H8V12H3.5V3.5Z"
						fill="var(--ds-accent)"
						fillOpacity="0.28"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'bool-crop':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="3.5"
						y="3.5"
						width="8.5"
						height="8.5"
						stroke="currentColor"
						strokeWidth="1.2"
						strokeDasharray="2 1.5"
					/>
					<rect x="8" y="8" width="8.5" height="8.5" stroke="currentColor" strokeWidth="1.35" />
					<rect x="8" y="8" width="4" height="4" fill="var(--ds-accent)" fillOpacity="0.45" />
				</svg>
			)
		case 'bool-outline':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="3.5"
						y="3.5"
						width="8.5"
						height="8.5"
						stroke="var(--ds-accent)"
						strokeWidth="1.3"
					/>
					<rect x="8" y="8" width="8.5" height="8.5" stroke="currentColor" strokeWidth="1.3" />
				</svg>
			)
		case 'bool-minus-back':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="3.5"
						y="3.5"
						width="8.5"
						height="8.5"
						stroke="var(--ds-accent)"
						strokeWidth="1.35"
						strokeDasharray="2 1.5"
					/>
					<path
						d="M12 8h4.5v8.5H8V12h4V8Z"
						fill="var(--ds-accent)"
						fillOpacity="0.32"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'shape-builder':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<circle
						cx="8"
						cy="10"
						r="4.8"
						fill="var(--ds-accent)"
						fillOpacity="0.25"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
					<circle cx="12.5" cy="10" r="4.8" stroke="var(--ds-accent)" strokeWidth="1.35" />
					<path
						d="M13.5 12.8l3.2 3.2"
						stroke="var(--ds-accent)"
						strokeWidth="1.6"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'width-tool':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M3.5 15.5C6.5 13 8.5 7 16.5 4.5"
						stroke="currentColor"
						strokeWidth="1.4"
						strokeLinecap="round"
					/>
					<path
						d="M6.2 6.8L13.8 13.2"
						stroke="var(--ds-accent)"
						strokeWidth="1.35"
						strokeLinecap="round"
					/>
					<circle cx="6.2" cy="6.8" r="1.9" fill="var(--ds-accent)" />
					<circle cx="13.8" cy="13.2" r="1.9" fill="var(--ds-accent)" />
					<rect x="8.6" y="8.6" width="2.8" height="2.8" rx="0.6" fill="currentColor" />
				</svg>
			)
		case 'blend-tool':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="2.8"
						y="10.8"
						width="5.8"
						height="5.8"
						rx="1"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
					<rect
						x="6.8"
						y="7"
						width="6"
						height="6"
						rx="2"
						fill="var(--ds-accent)"
						fillOpacity="0.22"
						stroke="var(--ds-accent)"
						strokeWidth="1.25"
					/>
					<circle
						cx="13.6"
						cy="6.4"
						r="3.2"
						fill="var(--ds-accent)"
						fillOpacity="0.35"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
				</svg>
			)
		case 'mesh-tool':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="3"
						y="3.5"
						width="14"
						height="13"
						rx="2"
						stroke="currentColor"
						strokeWidth="1.3"
					/>
					<path
						d="M3.2 10c4.5-2.2 9.1 2.2 13.6 0M10 3.7c-2.2 4.3 2.2 8.5 0 12.6"
						stroke="var(--ds-accent)"
						strokeWidth="1.3"
					/>
					<circle cx="10" cy="10" r="1.8" fill="var(--ds-accent)" />
				</svg>
			)
		case 'live-paint':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M6.5 3.2v13.6M13.5 3.2v13.6M3.2 6.5h13.6M3.2 13.5h13.6"
						stroke="currentColor"
						strokeWidth="1.25"
						strokeLinecap="round"
					/>
					<rect
						x="7.2"
						y="7.2"
						width="5.6"
						height="5.6"
						rx="0.8"
						fill="var(--ds-accent)"
						fillOpacity="0.82"
					/>
				</svg>
			)
		case 'intertwine':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<circle cx="8" cy="10" r="4.6" stroke="currentColor" strokeWidth="1.7" />
					<path
						d="M11.6 5.6a4.6 4.6 0 1 1-1.9 8.7"
						stroke="var(--ds-accent)"
						strokeWidth="1.7"
						strokeLinecap="round"
					/>
					<path
						d="M9.6 6.2a4.6 4.6 0 0 1 2.2-.8"
						stroke="var(--ds-accent)"
						strokeWidth="1.7"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'touch-type':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="3"
						y="4"
						width="11"
						height="12"
						rx="1.2"
						stroke="var(--ds-accent)"
						strokeWidth="1.3"
						strokeDasharray="2.2 1.6"
					/>
					<path
						d="M6.2 13.8L8.5 6.4L10.8 13.8M6.9 11.4h3.2"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<circle cx="15.2" cy="5.2" r="1.8" fill="var(--ds-accent)" />
					<path
						d="M14 9.5l3.2 1.8-1.6 1.1-.4 1.9-1.2-4.8Z"
						fill="currentColor"
					/>
				</svg>
			)
		case 'symbol-sprayer':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M4.5 11.5h5v5.5a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-5.5Z"
						stroke="currentColor"
						strokeWidth="1.4"
						strokeLinejoin="round"
					/>
					<path
						d="M5.5 11.5V9.5a1.5 1.5 0 0 1 3 0v2"
						stroke="currentColor"
						strokeWidth="1.4"
					/>
					<path
						d="M13.5 3.2l.8 2 2.1.2-1.6 1.4.5 2.1-1.8-1.1-1.8 1.1.5-2.1-1.6-1.4 2.1-.2.8-2Z"
						fill="var(--ds-accent)"
					/>
					<circle cx="15.8" cy="11.4" r="1.4" fill="var(--ds-accent)" fillOpacity="0.8" />
					<circle cx="12.2" cy="13.8" r="1.1" fill="currentColor" fillOpacity="0.65" />
				</svg>
			)
		case 'artboard':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M5.5 2.5v15M2.5 5.5h15"
						stroke="var(--ds-accent)"
						strokeWidth="1.4"
						strokeLinecap="round"
					/>
					<rect
						x="5.5"
						y="5.5"
						width="9.5"
						height="9.5"
						rx="0.8"
						fill="var(--ds-accent)"
						fillOpacity="0.16"
						stroke="currentColor"
						strokeWidth="1.5"
					/>
					<path
						d="M15 5.5v12M5.5 15h12"
						stroke="currentColor"
						strokeWidth="1.2"
						strokeOpacity="0.55"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'perspective-grid':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M10 3.2L17 6.8v6.8L10 17 3 13.6V6.8L10 3.2Z"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinejoin="round"
					/>
					<path
						d="M10 3.2V17M3 6.8L10 10.2L17 6.8M3 10.2L10 13.5L17 10.2"
						stroke="var(--ds-accent)"
						strokeWidth="1.2"
						strokeLinejoin="round"
					/>
					<path
						d="M10 3.2L17 6.8v6.8L10 17V3.2Z"
						fill="var(--ds-accent)"
						fillOpacity="0.18"
					/>
				</svg>
			)
		case 'graph-column':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M3.2 3.5v13h13.6"
						stroke="currentColor"
						strokeWidth="1.4"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<rect x="5.4" y="10.2" width="2.4" height="5.3" rx="0.5" fill="currentColor" fillOpacity="0.65" />
					<rect x="9.3" y="6.2" width="2.4" height="9.3" rx="0.5" fill="var(--ds-accent)" />
					<rect x="13.2" y="8.2" width="2.4" height="7.3" rx="0.5" fill="currentColor" fillOpacity="0.85" />
				</svg>
			)
		case 'graph-line':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M3.2 3.5v13h13.6"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<path
						d="M5 13l3.6-4.2 3.4 2.2 4.2-5.4"
						stroke="var(--ds-accent)"
						strokeWidth="1.6"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<circle cx="8.6" cy="8.8" r="1.4" fill="var(--ds-accent)" />
					<circle cx="16.2" cy="5.6" r="1.4" fill="var(--ds-accent)" />
				</svg>
			)
		case 'graph-area':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M3.2 3.5v13h13.6"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<path
						d="M4.6 15.5v-4.2l3.8-3.4 3.6 2 4.2-4.6v10.2H4.6Z"
						fill="var(--ds-accent)"
						fillOpacity="0.28"
						stroke="var(--ds-accent)"
						strokeWidth="1.35"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'graph-pie':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<circle cx="10" cy="10" r="6.4" stroke="currentColor" strokeWidth="1.4" />
					<path
						d="M10 10V3.6A6.4 6.4 0 0 1 16.4 10H10Z"
						fill="var(--ds-accent)"
						fillOpacity="0.82"
					/>
					<path d="M10 10L6 15" stroke="currentColor" strokeWidth="1.25" />
				</svg>
			)
		case 'graph-radar':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<polygon
						points="10,3 16.5,7.8 14,15.5 6,15.5 3.5,7.8"
						stroke="currentColor"
						strokeWidth="1.25"
						strokeOpacity="0.65"
					/>
					<polygon
						points="10,5.2 14.2,8.8 12.6,13.6 7.4,13.2 6.2,8.5"
						fill="var(--ds-accent)"
						fillOpacity="0.3"
						stroke="var(--ds-accent)"
						strokeWidth="1.35"
					/>
				</svg>
			)
		case 'graph-scatter':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M3.2 3.5v13h13.6"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<circle cx="6.5" cy="12.5" r="1.5" fill="var(--ds-accent)" />
					<circle cx="9.6" cy="9.2" r="1.5" fill="currentColor" />
					<circle cx="12.8" cy="10.4" r="1.5" fill="var(--ds-accent)" />
					<circle cx="15.2" cy="6.2" r="1.5" fill="var(--ds-accent)" />
				</svg>
			)
		case 'pen-join':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M3.5 14.5L10 6.5L16.5 14.5"
						stroke="currentColor"
						strokeWidth="1.45"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<path
						d="M8.4 4.2l3.2 0"
						stroke="var(--ds-accent)"
						strokeWidth="1.3"
						strokeLinecap="round"
						strokeDasharray="1.5 1.5"
					/>
					<circle cx="10" cy="6.5" r="2.1" fill="var(--ds-accent)" />
				</svg>
			)
		case 'repeat-radial':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<circle cx="10" cy="10" r="1.6" fill="var(--ds-accent)" />
					<circle cx="10" cy="4.2" r="1.7" stroke="currentColor" strokeWidth="1.25" />
					<circle cx="15" cy="7.1" r="1.7" stroke="currentColor" strokeWidth="1.25" />
					<circle cx="15" cy="12.9" r="1.7" stroke="currentColor" strokeWidth="1.25" />
					<circle cx="10" cy="15.8" r="1.7" stroke="currentColor" strokeWidth="1.25" />
					<circle cx="5" cy="12.9" r="1.7" stroke="currentColor" strokeWidth="1.25" />
					<circle cx="5" cy="7.1" r="1.7" stroke="currentColor" strokeWidth="1.25" />
				</svg>
			)
		case 'repeat-grid':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect x="3.5" y="3.5" width="5" height="5" rx="1" fill="var(--ds-accent)" />
					<rect
						x="11.5"
						y="3.5"
						width="5"
						height="5"
						rx="1"
						stroke="currentColor"
						strokeWidth="1.3"
					/>
					<rect
						x="3.5"
						y="11.5"
						width="5"
						height="5"
						rx="1"
						stroke="currentColor"
						strokeWidth="1.3"
					/>
					<rect
						x="11.5"
						y="11.5"
						width="5"
						height="5"
						rx="1"
						stroke="currentColor"
						strokeWidth="1.3"
					/>
				</svg>
			)
		case 'repeat-mirror':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<line
						x1="10"
						y1="2.8"
						x2="10"
						y2="17.2"
						stroke="var(--ds-accent)"
						strokeWidth="1.3"
						strokeDasharray="2 2"
					/>
					<path
						d="M7.5 5.2L3.5 10l4 4.8V5.2Z"
						fill="var(--ds-accent)"
						fillOpacity="0.3"
						stroke="currentColor"
						strokeWidth="1.25"
						strokeLinejoin="round"
					/>
					<path
						d="M12.5 5.2l4 4.8-4 4.8V5.2Z"
						stroke="currentColor"
						strokeWidth="1.25"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'recolor-artwork':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<circle cx="10" cy="10" r="6.5" stroke="currentColor" strokeWidth="1.35" />
					<circle cx="10" cy="6.2" r="1.8" fill="var(--ds-accent)" />
					<circle cx="6.7" cy="12" r="1.8" fill="currentColor" fillOpacity="0.7" />
					<circle cx="13.3" cy="12" r="1.8" fill="var(--ds-accent)" fillOpacity="0.45" />
				</svg>
			)
		case 'image-trace':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="3"
						y="3.5"
						width="14"
						height="13"
						rx="1.8"
						stroke="currentColor"
						strokeWidth="1.25"
					/>
					<path
						d="M4.5 13.5C7 9 9.5 11.5 12 7.5s3.5 2 3.5 4.5"
						stroke="var(--ds-accent)"
						strokeWidth="1.5"
						strokeLinecap="round"
					/>
					<circle cx="12" cy="7.5" r="1.5" fill="var(--ds-accent)" />
				</svg>
			)
		case 'bool-exclude':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="3.5"
						y="3.5"
						width="8.5"
						height="8.5"
						fill="var(--ds-accent)"
						fillOpacity="0.25"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
					<rect
						x="8"
						y="8"
						width="8.5"
						height="8.5"
						fill="var(--ds-accent)"
						fillOpacity="0.25"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
					<rect x="8" y="8" width="4" height="4" fill="var(--ds-surface)" />
				</svg>
			)
		case 'ai-guide':
			return <Sparkles className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'pixel-1px':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="4"
						y="4"
						width="12"
						height="12"
						stroke="currentColor"
						strokeWidth="1.2"
						opacity="0.4"
					/>
					<rect x="8" y="8" width="4" height="4" fill="var(--ds-accent)" />
				</svg>
			)
		case 'pixel-2px':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="4"
						y="4"
						width="12"
						height="12"
						stroke="currentColor"
						strokeWidth="1.2"
						opacity="0.4"
					/>
					<rect x="6.5" y="6.5" width="7" height="7" fill="var(--ds-accent)" />
				</svg>
			)
		case 'pixel-mirror':
			return <SplitSquareHorizontal className={className} strokeWidth={1.7} aria-hidden="true" />
		case 'heal-spot':
			return <ToolIcon tool="heal" className={className} />
		case 'heal-clone':
			return <AtelierIconImg name="clone-stamp" className={className} />
		case 'tone-dodge':
			return <ToolIcon tool="tone-brush" className={className} />
		case 'tone-burn':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<path
						d="M6.5 14.5C5.2 12 6 8.5 9.2 6.5c.8 2.1 2.2 2.4 3.4 1.6 1.8 2.2 1.6 5.5-.8 7-2 1.2-4.2.9-5.3-.6Z"
						stroke="currentColor"
						strokeWidth="1.45"
						strokeLinejoin="round"
					/>
					<circle cx="10" cy="12.5" r="1.5" fill="var(--ds-accent)" />
				</svg>
			)
		case 'tone-sponge':
			return (
				<svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
					<rect
						x="3.5"
						y="6"
						width="13"
						height="8"
						rx="2.5"
						stroke="currentColor"
						strokeWidth="1.45"
					/>
					<circle cx="7.5" cy="9.5" r="0.9" fill="var(--ds-accent)" />
					<circle cx="11.5" cy="11" r="1.1" fill="var(--ds-accent)" />
					<circle cx="13.2" cy="8.5" r="0.75" fill="currentColor" />
				</svg>
			)
	}
}

export type LayerActionIconId =
	| 'crisp'
	| 'clip'
	| 'alpha-lock'
	| 'guide'
	| 'lock'
	| 'unlock'
	| 'convert'
	| 'flip-h'
	| 'flip-v'
	| 'rotate-90'
	| 'center'
	| 'fit'
	| 'align'
	| 'rename'
	| 'duplicate'
	| 'group'
	| 'solo'
	| 'mask'
	| 'merge'
	| 'export'
	| 'extract-adj'
	| 'delete'

/**
 * Custom Fusion-style 16x16 duotone micro-icons for Props & Layer Context Menu.
 * Uses only currentColor (structural lines) + var(--ds-accent) (active directional/focal cues).
 */
export function LayerActionIcon({
	name,
	active = false,
	className = 'h-3.5 w-3.5'
}: {
	name: LayerActionIconId
	active?: boolean
	className?: string
}) {
	const accent = active ? 'currentColor' : 'var(--ds-accent)'
	switch (name) {
		case 'crisp':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<rect x="2.5" y="2.5" width="5" height="5" fill={accent} />
					<rect x="8.5" y="8.5" width="5" height="5" fill="currentColor" fillOpacity="0.85" />
					<rect
						x="8.5"
						y="2.5"
						width="5"
						height="5"
						stroke="currentColor"
						strokeWidth="1.2"
						strokeOpacity="0.55"
					/>
					<rect
						x="2.5"
						y="8.5"
						width="5"
						height="5"
						stroke="currentColor"
						strokeWidth="1.2"
						strokeOpacity="0.55"
					/>
				</svg>
			)
		case 'clip':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M4.5 2.5v5.5a2 2 0 002 2h6"
						stroke="currentColor"
						strokeWidth="1.45"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<path
						d="M10.2 7.6L12.8 10l-2.6 2.4"
						stroke={accent}
						strokeWidth="1.5"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<line
						x1="3"
						y1="13.5"
						x2="13"
						y2="13.5"
						stroke="currentColor"
						strokeWidth="1.4"
						strokeOpacity="0.5"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'alpha-lock':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<rect x="2" y="2" width="3.5" height="3.5" fill="currentColor" fillOpacity="0.45" />
					<rect x="5.5" y="5.5" width="3.5" height="3.5" fill="currentColor" fillOpacity="0.45" />
					<rect x="9" y="2" width="3.5" height="3.5" fill="currentColor" fillOpacity="0.45" />
					<rect x="2" y="9" width="3.5" height="3.5" fill="currentColor" fillOpacity="0.45" />
					<path
						d="M9.5 10V8.8a1.8 1.8 0 013.6 0V10"
						stroke={accent}
						strokeWidth="1.35"
						strokeLinecap="round"
					/>
					<rect x="8.2" y="10" width="6.2" height="4.5" rx="1" fill={accent} />
				</svg>
			)
		case 'guide':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<rect
						x="2.5"
						y="2.5"
						width="11"
						height="11"
						rx="1.5"
						stroke="currentColor"
						strokeWidth="1.3"
						strokeDasharray="2.5 2"
					/>
					<path
						d="M6.2 10.5l4.4-4.4M9.1 5.6l1.8 1.8"
						stroke={accent}
						strokeWidth="1.45"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'lock':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M5 7V5.3a3 3 0 016 0V7"
						stroke="currentColor"
						strokeWidth="1.4"
						strokeLinecap="round"
					/>
					<rect
						x="3.5"
						y="7"
						width="9"
						height="6.5"
						rx="1.4"
						fill={accent}
						fillOpacity="0.24"
						stroke={accent}
						strokeWidth="1.4"
					/>
					<circle cx="8" cy="10.2" r="1" fill={accent} />
				</svg>
			)
		case 'unlock':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M5 7V5.3a3 3 0 015.7-1.2"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinecap="round"
					/>
					<rect
						x="3.5"
						y="7"
						width="9"
						height="6.5"
						rx="1.4"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
				</svg>
			)
		case 'convert':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<rect
						x="2"
						y="4.5"
						width="4.5"
						height="7"
						rx="0.8"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
					<circle
						cx="12"
						cy="8"
						r="2.5"
						fill={accent}
						fillOpacity="0.22"
						stroke={accent}
						strokeWidth="1.35"
					/>
					<path
						d="M7.5 8h2M8.7 6.8L9.8 8 8.7 9.2"
						stroke={accent}
						strokeWidth="1.3"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'flip-h':
			// Classic asymmetric right-triangle reflection across a crisp vertical copper mirror axis
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<line
						x1="8"
						y1="1.5"
						x2="8"
						y2="14.5"
						stroke={accent}
						strokeWidth="1.5"
						strokeLinecap="round"
					/>
					<path
						d="M5.6 2.8L1.4 13.2H5.6V2.8Z"
						fill="currentColor"
						stroke="currentColor"
						strokeWidth="0.5"
						strokeLinejoin="round"
					/>
					<path
						d="M10.4 3.4L14.2 12.8H10.4V3.4Z"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'flip-v':
			// Classic asymmetric right-triangle reflection across a crisp horizontal copper mirror axis
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<line
						x1="1.5"
						y1="8"
						x2="14.5"
						y2="8"
						stroke={accent}
						strokeWidth="1.5"
						strokeLinecap="round"
					/>
					<path
						d="M2.8 5.6L13.2 1.4V5.6H2.8Z"
						fill="currentColor"
						stroke="currentColor"
						strokeWidth="0.5"
						strokeLinejoin="round"
					/>
					<path
						d="M3.4 10.4L12.8 14.2V10.4H3.4Z"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'rotate-90':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<rect
						x="3"
						y="7.5"
						width="5.5"
						height="5.5"
						rx="1"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
					<path
						d="M7.5 3.2A4.8 4.8 0 0112.8 8v1.2"
						stroke={accent}
						strokeWidth="1.45"
						strokeLinecap="round"
					/>
					<path
						d="M11 7.6l1.8 1.9 1.7-1.9"
						stroke={accent}
						strokeWidth="1.45"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'center':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M8 1.8v2.4M8 11.8v2.4M1.8 8h2.4M11.8 8h2.4"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinecap="round"
					/>
					<rect
						x="5.5"
						y="5.5"
						width="5"
						height="5"
						rx="0.9"
						fill={accent}
						fillOpacity="0.28"
						stroke={accent}
						strokeWidth="1.35"
					/>
				</svg>
			)
		case 'fit':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M2.5 5.5V3a.5.5 0 01.5-.5h2.5M10.5 2.5H13a.5.5 0 01.5.5v2.5M13.5 10.5V13a.5.5 0 01-.5.5h-2.5M5.5 13.5H3a.5.5 0 01-.5-.5v-2.5"
						stroke="currentColor"
						strokeWidth="1.4"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<rect x="6" y="6" width="4" height="4" rx="0.6" fill={accent} />
				</svg>
			)
		case 'align':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<line
						x1="3"
						y1="2"
						x2="3"
						y2="14"
						stroke={accent}
						strokeWidth="1.5"
						strokeLinecap="round"
					/>
					<rect
						x="5.5"
						y="3.5"
						width="8"
						height="3.5"
						rx="0.8"
						stroke="currentColor"
						strokeWidth="1.3"
					/>
					<rect
						x="5.5"
						y="9"
						width="5.5"
						height="3.5"
						rx="0.8"
						fill="currentColor"
						fillOpacity="0.2"
						stroke="currentColor"
						strokeWidth="1.3"
					/>
				</svg>
			)
		case 'rename':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M6.5 3h3M6.5 13h3M8 3v10"
						stroke={accent}
						strokeWidth="1.4"
						strokeLinecap="round"
					/>
					<path
						d="M2.5 6.5h2.8M2.5 9.5h2.8M10.7 6.5h2.8M10.7 9.5h2"
						stroke="currentColor"
						strokeWidth="1.3"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'duplicate':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<rect
						x="2.5"
						y="5.5"
						width="7.5"
						height="7.5"
						rx="1.2"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
					<path
						d="M6 5.5V4a1.2 1.2 0 011.2-1.2h5.1A1.2 1.2 0 0113.5 4v5.1a1.2 1.2 0 01-1.2 1.2H10"
						stroke={accent}
						strokeWidth="1.35"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'group':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M2.2 4.5a1.2 1.2 0 011.2-1.2h3.1l1.3 1.5h4.8a1.2 1.2 0 011.2 1.2v5.8a1.2 1.2 0 01-1.2 1.2H3.4a1.2 1.2 0 01-1.2-1.2V4.5Z"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinejoin="round"
					/>
					<line
						x1="5"
						y1="8.8"
						x2="11"
						y2="8.8"
						stroke={accent}
						strokeWidth="1.35"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'solo':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M1.8 8s2.4-4 6.2-4 6.2 4 6.2 4-2.4 4-6.2 4-6.2-4-6.2-4Z"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinejoin="round"
					/>
					<circle cx="8" cy="8" r="1.9" fill={accent} />
				</svg>
			)
		case 'mask':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<rect
						x="2"
						y="3"
						width="12"
						height="10"
						rx="1.5"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
					<circle
						cx="8"
						cy="8"
						r="2.6"
						fill={active ? accent : 'currentColor'}
						fillOpacity={active ? '0.9' : '0.85'}
					/>
				</svg>
			)
		case 'merge':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M2.5 11.5L8 14l5.5-2.5"
						stroke="currentColor"
						strokeWidth="1.4"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<path
						d="M8 2.2v7.2M5.5 7.2L8 9.7l2.5-2.5"
						stroke={accent}
						strokeWidth="1.45"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'export':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M3 10.5V12a1.5 1.5 0 001.5 1.5h7A1.5 1.5 0 0013 12v-1.5"
						stroke="currentColor"
						strokeWidth="1.4"
						strokeLinecap="round"
					/>
					<path
						d="M8 9.8V2.6M5.5 5L8 2.5 10.5 5"
						stroke={accent}
						strokeWidth="1.45"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'extract-adj':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.35" />
					<path d="M8 2.5a5.5 5.5 0 010 11V2.5Z" fill={accent} />
				</svg>
			)
		case 'delete':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M3 4.5h10M6 4.5V3.2a.7.7 0 01.7-.7h2.6a.7.7 0 01.7.7v1.3M4.5 4.5l.6 8.2a1 1 0 001 .9h3.8a1 1 0 001-.9l.6-8.2"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			)
	}
}

export type RelightIconId =
	| 'relight-power'
	| 'light-point'
	| 'light-dir'
	| 'light-rim'
	| 'lights'
	| 'surface'
	| 'shadows'
	| 'delight'
	| 'layer-mat'
	| 'depth-fx'
	| 'maps'
	| 'presets-edit'

export function RelightIcon({
	icon,
	active = false,
	className = 'h-3.5 w-3.5 shrink-0'
}: {
	icon: RelightIconId
	active?: boolean
	className?: string
}) {
	const accent = 'var(--ds-accent)'
	switch (icon) {
		case 'relight-power':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<circle
						cx="8"
						cy="8"
						r="3.2"
						fill={active ? accent : 'none'}
						fillOpacity={active ? '0.92' : '0'}
						stroke={active ? accent : 'currentColor'}
						strokeWidth="1.35"
					/>
					<path
						d="M8 1.6v1.8M8 12.6v1.8M1.6 8h1.8M12.6 8h1.8M3.5 3.5l1.3 1.3M11.2 11.2l1.3 1.3M12.5 3.5l-1.3 1.3M4.8 11.2l-1.3 1.3"
						stroke={active ? accent : 'currentColor'}
						strokeWidth="1.3"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'light-point':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<circle cx="8" cy="8" r="2.6" fill={accent} fillOpacity={active ? '1' : '0.88'} />
					<path
						d="M8 2v2M8 12v2M2 8h2M12 8h2M3.8 3.8l1.4 1.4M10.8 10.8l1.4 1.4M12.2 3.8l-1.4 1.4M5.2 10.8l-1.4 1.4"
						stroke="currentColor"
						strokeWidth="1.3"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'light-dir':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M3 3l4.2 4.2M6.8 2.4L11 6.6M2.4 6.8L6.6 11"
						stroke={accent}
						strokeWidth="1.4"
						strokeLinecap="round"
					/>
					<path
						d="M6.8 13.4h6.8M9.5 10.6l3.2 2.8"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinecap="round"
					/>
					<path
						d="M7.6 7.6l-2.4-.3.3-2.4"
						stroke={accent}
						strokeWidth="1.25"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'light-rim':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<circle
						cx="8.4"
						cy="8"
						r="4.8"
						fill="currentColor"
						fillOpacity="0.16"
						stroke="currentColor"
						strokeWidth="1.3"
					/>
					<path
						d="M5.4 3.7a5.2 5.2 0 000 8.6"
						stroke={accent}
						strokeWidth="2.1"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'lights':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M5.2 3.4h5.6l-1.2 3.4H6.4L5.2 3.4Z"
						stroke="currentColor"
						strokeWidth="1.3"
						strokeLinejoin="round"
					/>
					<path
						d="M6.4 6.8L3.4 13h9.2L9.6 6.8"
						fill={accent}
						fillOpacity="0.22"
						stroke={accent}
						strokeWidth="1.3"
						strokeLinejoin="round"
					/>
					<line
						x1="8"
						y1="1.8"
						x2="8"
						y2="3.4"
						stroke="currentColor"
						strokeWidth="1.3"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'surface':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<circle cx="8" cy="8" r="5.4" stroke="currentColor" strokeWidth="1.35" />
					<path
						d="M5.2 6.2a3.4 3.4 0 013.4-2.4"
						stroke={accent}
						strokeWidth="1.7"
						strokeLinecap="round"
					/>
					<circle cx="5.8" cy="5.8" r="1.2" fill={accent} />
					<path
						d="M4.2 11.4c1.6 1 4.4 1.2 6.8-.4"
						stroke="currentColor"
						strokeOpacity="0.5"
						strokeWidth="1.2"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'shadows':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M7.8 9.2l5.8 3.6H6.2l-3-2.2"
						fill={accent}
						fillOpacity="0.26"
						stroke={accent}
						strokeWidth="1.2"
						strokeLinejoin="round"
					/>
					<rect
						x="2.6"
						y="3.4"
						width="5.6"
						height="6.4"
						rx="1"
						fill="var(--ds-surface)"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
				</svg>
			)
		case 'delight':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<rect
						x="2.4"
						y="2.6"
						width="11.2"
						height="10.8"
						rx="1.6"
						stroke="currentColor"
						strokeWidth="1.35"
					/>
					<path d="M13.2 3L3 13.2h10.2V3Z" fill="currentColor" fillOpacity="0.16" />
					<path d="M2.6 13.4L13.4 2.6" stroke={accent} strokeWidth="1.5" strokeLinecap="round" />
				</svg>
			)
		case 'layer-mat':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M2.2 7.2L8 4l5.8 3.2L8 10.4 2.2 7.2Z"
						fill={accent}
						fillOpacity={active ? '0.32' : '0.18'}
						stroke={active ? accent : 'currentColor'}
						strokeWidth="1.3"
						strokeLinejoin="round"
					/>
					<path
						d="M2.8 10.6L8 13.4l5.2-2.8"
						stroke="currentColor"
						strokeWidth="1.3"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			)
		case 'depth-fx':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<circle
						cx="6.4"
						cy="6.8"
						r="3.4"
						stroke={accent}
						strokeWidth="1.4"
						fill={accent}
						fillOpacity="0.16"
					/>
					<circle
						cx="10.8"
						cy="9.2"
						r="2.5"
						stroke="currentColor"
						strokeWidth="1.25"
						strokeDasharray="2 1.6"
					/>
					<path
						d="M2.4 13.2c1.8-.8 3.8-.8 5.6 0s3.8.8 5.6 0"
						stroke="currentColor"
						strokeWidth="1.25"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'maps':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M8 2.2L13.4 5.2v5.6L8 13.8 2.6 10.8V5.2L8 2.2Z"
						stroke="currentColor"
						strokeWidth="1.3"
						strokeLinejoin="round"
					/>
					<path
						d="M8 8V2.4M8 8l5.2 2.8M8 8L2.8 10.8"
						stroke={accent}
						strokeWidth="1.3"
						strokeLinecap="round"
					/>
				</svg>
			)
		case 'presets-edit':
			return (
				<svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
					<path
						d="M2.5 5h11M2.5 11h11"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinecap="round"
					/>
					<circle
						cx="5.8"
						cy="5"
						r="1.7"
						fill={accent}
						stroke="var(--ds-surface)"
						strokeWidth="0.6"
					/>
					<circle
						cx="10.4"
						cy="11"
						r="1.7"
						fill={accent}
						stroke="var(--ds-surface)"
						strokeWidth="0.6"
					/>
				</svg>
			)
	}
}
