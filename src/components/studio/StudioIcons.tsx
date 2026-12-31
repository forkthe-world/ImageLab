// Fusion 360-Style Duotone Studio Micro-Icons & Forged Atelier Tool Icons
// -----------------------------------------------------------------------
// Description: Frosted-acrylic Atelier PNG icons for all primary tools & sub-menu variants,
// plus duotone micro-icons for inspector actions, relight controls, and timeline tiles.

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
		return <AtelierIconImg name="poly-lasso" className={className} />
	}
	if (shape === 'magnetic-lasso') {
		return <AtelierIconImg name="magnetic-lasso" className={className} />
	}
	if (shape === 'smart-object') {
		return <AtelierIconImg name="smart-select" className={className} />
	}
	if (shape === 'smart-brush') {
		return <AtelierIconImg name="smart-brush" className={className} />
	}
	if (shape === 'smart-wand') {
		return <AtelierIconImg name="ai-edit" className={className} />
	}
	if (shape === 'smart-range') {
		return <AtelierIconImg name="smart-range" className={className} />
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
	if (tool === 'clone') {
		return <AtelierIconImg name="clone-stamp" className={className} />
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

export const TOOL_SUB_ICON_ASSET: Record<
	Exclude<ToolSubIconId, 'swatch-brush' | 'swatch-shape'>,
	string
> = {
	move: 'select',
	'direct-select': 'direct-select',
	'center-layer': 'center-layer',
	'fit-canvas': 'fit-canvas',

	'marquee-rect': 'marquee',
	'marquee-ellipse': 'marquee-ellipse',
	'marquee-lasso': 'lasso',
	'marquee-poly-lasso': 'poly-lasso',
	'marquee-magnetic-lasso': 'magnetic-lasso',
	'marquee-smart-object': 'smart-select',
	'marquee-smart-brush': 'smart-brush',
	'marquee-smart-wand': 'ai-edit',
	'marquee-smart-range': 'smart-range',
	'select-subject': 'select-subject',

	'crop-free': 'crop',
	'ratio-square': 'ratio-square',
	'ratio-portrait': 'ratio-portrait',
	'ratio-landscape': 'ratio-landscape',
	'crop-trim': 'crop-trim',
	'canvas-resize': 'canvas-resize',

	'hand-pan': 'hand',
	'zoom-tool': 'zoom',
	'zoom-in': 'zoom-in',
	'zoom-out': 'zoom-out',
	'zoom-100': 'zoom-100',

	'brush-round': 'brush-round',
	'brush-calligraphy': 'brush-calligraphy',
	'brush-bristle': 'brush-bristle',
	'brush-spray': 'brush-spray',
	'brush-charcoal': 'brush-charcoal',

	'fill-linear': 'fill',
	'fill-radial': 'fill-radial',
	'fill-conic': 'fill-conic',
	'fill-bucket': 'paint-bucket',

	'mask-ai': 'mask-brush',
	'mask-opacity': 'mask',
	'mask-invert': 'mask-invert',
	'eraser-pixel': 'mask-eraser',
	'eraser-opacity': 'mask-eraser',
	'eraser-ai': 'eraser-ai',

	'doodle-ink': 'doodle',
	'clear-overlay': 'clear-overlay',

	'pen-tool': 'doodle',
	'pen-curvature': 'pen-curvature',
	'pen-pencil': 'pen-pencil',
	'pen-smooth': 'pen-smooth',
	'pen-join': 'pen-join',
	'pen-eraser': 'pen-eraser',
	'pen-scissors': 'pen-scissors',
	'pen-knife': 'pen-knife',
	'pen-add': 'pen-add',
	'pen-delete': 'pen-delete',
	'pen-convert': 'pen-convert',

	'bool-unite': 'bool-unite',
	'bool-subtract': 'bool-subtract',
	'bool-intersect': 'bool-intersect',
	'bool-exclude': 'bool-exclude',
	'bool-divide': 'bool-divide',
	'bool-trim': 'bool-trim',
	'bool-merge': 'bool-merge',
	'bool-crop': 'bool-crop',
	'bool-outline': 'bool-outline',
	'bool-minus-back': 'bool-minus-back',

	'shape-builder': 'shape-builder',
	'width-tool': 'width',
	'blend-tool': 'blend',
	'mesh-tool': 'mesh',
	'live-paint': 'live-paint',
	intertwine: 'intertwine',
	'repeat-radial': 'repeat-radial',
	'repeat-grid': 'repeat-grid',
	'repeat-mirror': 'repeat-mirror',
	'recolor-artwork': 'recolor-artwork',
	'image-trace': 'image-trace',
	'ai-guide': 'generate',

	'shape-rect': 'shape-rect',
	'shape-rounded-rect': 'shape-rounded-rect',
	'shape-ellipse': 'shape-ellipse',
	'shape-polygon': 'shape-polygon',
	'shape-star': 'shape-star',
	'shape-line': 'shape-line',
	'shape-arrow': 'shape-arrow',
	'procedural-studio': 'shape',
	'pattern-studio': 'pattern',

	'cutout-tool': 'cutout',
	'ai-cutout': 'ai-edit',
	'ai-explode': 'ai-explode',

	'text-type': 'text',
	'text-heading': 'text-heading',
	'text-on-path': 'text-on-path',
	'touch-type': 'touch-type',
	'symbol-sprayer': 'symbol-sprayer',
	artboard: 'artboard',
	'perspective-grid': 'perspective-grid',

	'graph-column': 'graph',
	'graph-line': 'graph-line',
	'graph-area': 'graph-area',
	'graph-pie': 'graph-pie',
	'graph-radar': 'graph-radar',
	'graph-scatter': 'graph-scatter',

	'light-point': 'light-point',
	'light-directional': 'light-directional',
	'light-rim': 'light-rim',
	'light-add': 'light-add',

	eyedropper: 'eyedropper',
	copy: 'copy',

	'wipe-relight': 'relight',
	'wipe-history': 'wipe-history',
	'wipe-toggle': 'wipe',

	'pixel-1px': 'pixel-1px',
	'pixel-2px': 'pixel-2px',
	'pixel-mirror': 'symmetry',

	'heal-spot': 'heal',
	'heal-brush': 'mask-brush',
	'heal-remove': 'eraser-ai',
	'heal-patch': 'lasso',
	'heal-clone': 'clone-stamp',
	'tone-dodge': 'tone-brush',
	'tone-burn': 'tone-burn',
	'tone-sponge': 'tone-sponge'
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
	if (icon === 'swatch-brush' || icon === 'swatch-shape') {
		const fill = swatchColor ?? 'var(--ds-accent)'
		return (
			<span
				aria-hidden="true"
				style={{
					background: `linear-gradient(135deg, rgba(255,253,249,0.42) 0%, rgba(255,253,249,0.06) 52%, transparent 100%), ${fill}`,
					boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.55), 0 1px 2px rgba(0,0,0,0.22)'
				}}
				className={`border-border-strong inline-block shrink-0 border ${
					icon === 'swatch-brush' ? 'rounded-full' : 'rounded-[4px]'
				} ${className}`}
			/>
		)
	}
	return <AtelierIconImg name={TOOL_SUB_ICON_ASSET[icon]} className={className} />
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
