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
import type {
	HistoryOpKind,
	SelectionShape,
	ToolId,
	ViewChannel,
	WorkspaceMode
} from '../../lib/types'
import type { ToolSubIconId } from './toolVariants'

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
