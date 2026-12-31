// Dock Panel Content Registry
// ---------------------------
// Description: Maps each DockPanelId to its Atelier label, Lucide icon, and rendered body so
// any panel can live seamlessly inside Left Dock, Right Dock, stacked splits, icon rails, or floats.

import {
	Aperture,
	BarChart3,
	BookOpen,
	Boxes,
	Brush,
	Camera,
	History,
	Images,
	Layers,
	Palette,
	ShieldCheck,
	SlidersHorizontal,
	Sparkles,
	Sun,
	Type
} from 'lucide-react'
import { useBrushLibraryStore } from '../../../lib/brush/brushLibraryStore'
import type { DockPanelId } from '../../../lib/dockLayout'
import { translate, type I18nKey, type LocaleId } from '../../../lib/i18n'
import { useShootStore } from '../../../store/shootStore'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { AiStudioTab } from '../inspector/AiStudioTab'
import { LayerInspectorTab } from '../inspector/LayerInspectorTab'
import { RefsBrandTab } from '../inspector/RefsBrandTab'
import { RelightInspectorTab } from '../inspector/RelightInspectorTab'
import { LayersPanel } from '../LayersPanel'
import { BrushesPanel } from '../panels/BrushesPanel'
import { ColorPanel } from '../panels/ColorPanel'
import { DarkroomGradingPanel } from '../panels/DarkroomGradingPanel'
import { HistoryPanel } from '../panels/HistoryPanel'
import { ModelsBiblePanel } from '../panels/ModelsBiblePanel'
import { PagesPanel } from '../panels/PagesPanel'
import { PreflightPanel } from '../panels/PreflightPanel'
import { ShootSessionPanel } from '../panels/ShootSessionPanel'
import { TextStylesPanel } from '../panels/TextStylesPanel'
import { ScopesPanel } from '../ScopesPanel'

const PANEL_LABEL_KEYS: Record<DockPanelId, { full: I18nKey; compact: I18nKey }> = {
	color: { full: 'dockColor', compact: 'dockColor' },
	layers: { full: 'dockLayers', compact: 'dockLayers' },
	layer: { full: 'dockPropsFull', compact: 'dockPropsCompact' },
	ai: { full: 'dockAiFull', compact: 'dockAiCompact' },
	relight: { full: 'dockRelightFull', compact: 'dockRelightCompact' },
	refs: { full: 'dockRefsFull', compact: 'dockRefsCompact' },
	scopes: { full: 'dockScopes', compact: 'dockScopes' },
	history: { full: 'dockHistory', compact: 'dockHistoryCompact' },
	models: { full: 'dockModelsFull', compact: 'dockModelsCompact' },
	'shoot-session': { full: 'dockSessionFull', compact: 'dockSessionCompact' },
	grading: { full: 'dockGradingFull', compact: 'dockGradingCompact' },
	brushes: { full: 'dockBrushes', compact: 'dockBrushesCompact' },
	pages: { full: 'dockPagesFull', compact: 'dockPagesCompact' },
	'text-styles': { full: 'dockStylesFull', compact: 'dockStylesCompact' },
	preflight: { full: 'dockPreflightFull', compact: 'dockPreflightCompact' }
}

export function getDockPanelLabel(
	panelId: DockPanelId,
	compact = false,
	locale?: LocaleId
): string {
	const resolved = locale ?? useStudioStore.getState().settings.locale
	const keys = PANEL_LABEL_KEYS[panelId]
	return translate(resolved, compact ? keys.compact : keys.full)
}

export function DockPanelIcon({
	panelId,
	className = 'h-3.5 w-3.5'
}: {
	panelId: DockPanelId
	className?: string
}) {
	switch (panelId) {
		case 'color':
			return <Palette className={className} aria-hidden="true" />
		case 'layers':
			return <Layers className={className} aria-hidden="true" />
		case 'layer':
			return <SlidersHorizontal className={className} aria-hidden="true" />
		case 'ai':
			return <Sparkles className={className} aria-hidden="true" />
		case 'relight':
			return <Sun className={className} aria-hidden="true" />
		case 'refs':
			return <Images className={className} aria-hidden="true" />
		case 'scopes':
			return <BarChart3 className={className} aria-hidden="true" />
		case 'history':
			return <History className={className} aria-hidden="true" />
		case 'models':
			return <Boxes className={className} aria-hidden="true" />
		case 'shoot-session':
			return <Camera className={className} aria-hidden="true" />
		case 'grading':
			return <Aperture className={className} aria-hidden="true" />
		case 'brushes':
			return <Brush className={className} aria-hidden="true" />
		case 'pages':
			return <BookOpen className={className} aria-hidden="true" />
		case 'text-styles':
			return <Type className={className} aria-hidden="true" />
		case 'preflight':
			return <ShieldCheck className={className} aria-hidden="true" />
	}
}

export function DockPanelTabLabel({
	panelId,
	compact
}: {
	panelId: DockPanelId
	compact: boolean
}) {
	const locale = useStudioStore((s) => s.settings.locale)
	const refCount = useStudioStore((s) =>
		panelId === 'refs' ? getActiveDocument(s).references.filter((r) => r.enabled).length : 0
	)
	const layerCount = useStudioStore((s) =>
		panelId === 'layers' ? getActiveDocument(s).layers.length : 0
	)
	const pageCount = useStudioStore((s) =>
		panelId === 'pages' ? (getActiveDocument(s).artboards?.length ?? 1) : 0
	)
	const shootCount = useShootStore((s) => (panelId === 'shoot-session' ? s.items.length : 0))
	const importedBrushCount = useBrushLibraryStore((s) =>
		panelId === 'brushes'
			? s.presets.reduce((acc, p) => acc + (p.folder === 'imported' ? 1 : 0), 0)
			: 0
	)
	const base = getDockPanelLabel(panelId, compact, locale)
	if (panelId === 'refs' && !compact) return <>{`${base} (${refCount}/14)`}</>
	if (panelId === 'brushes' && importedBrushCount > 0) {
		return (
			<span className="inline-flex items-center gap-1.5">
				<span>{base}</span>
				<span className="font-mono-num bg-accent-soft text-accent-ink rounded-full px-1.5 py-px text-[9px] leading-none font-semibold">
					+{importedBrushCount}
				</span>
			</span>
		)
	}
	if (panelId === 'pages' && pageCount > 1) {
		return (
			<span className="inline-flex items-center gap-1.5">
				<span>{base}</span>
				<span className="font-mono-num bg-elevated text-ink-faint rounded-full px-1.5 py-px text-[9px] leading-none">
					{pageCount}
				</span>
			</span>
		)
	}
	if (panelId === 'shoot-session' && shootCount > 0) {
		return (
			<span className="inline-flex items-center gap-1.5">
				<span>{base}</span>
				<span className="font-mono-num bg-elevated text-ink-faint rounded-full px-1.5 py-px text-[9px] leading-none">
					{shootCount}
				</span>
			</span>
		)
	}
	if (panelId === 'layers' && layerCount > 0) {
		return (
			<span className="inline-flex items-center gap-1.5">
				<span>{base}</span>
				<span className="font-mono-num bg-elevated text-ink-faint rounded-full px-1.5 py-px text-[9px] leading-none">
					{layerCount}
				</span>
			</span>
		)
	}
	return <>{base}</>
}

export function DockPanelBody({ panelId }: { panelId: DockPanelId }) {
	const lastError = useStudioStore((s) => s.lastError)
	const clearError = useStudioStore((s) => s.clearError)

	// Layers, History, AI, Relight & Brushes own their full-height flex layouts, scrollers, and sticky footers
	if (panelId === 'layers') {
		return <LayersPanel />
	}
	if (panelId === 'brushes') {
		return <BrushesPanel />
	}
	if (panelId === 'pages') {
		return <PagesPanel />
	}
	if (panelId === 'text-styles') {
		return <TextStylesPanel />
	}
	if (panelId === 'preflight') {
		return <PreflightPanel />
	}
	if (panelId === 'history') {
		return <HistoryPanel />
	}
	if (panelId === 'ai') {
		return <AiStudioTab />
	}
	if (panelId === 'relight') {
		return <RelightInspectorTab />
	}

	const showErrorBanner = Boolean(lastError) && (panelId === 'layer' || panelId === 'models')

	return (
		<div key={panelId} className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-2 text-xs">
			{showErrorBanner && lastError && (
				<div className="border-danger/50 bg-danger/10 text-danger flex items-start justify-between gap-2 rounded border p-2 text-[11px]">
					<span>{lastError}</span>
					<button type="button" onClick={clearError} className="underline">
						×
					</button>
				</div>
			)}

			{panelId === 'color' && <ColorPanel />}
			{panelId === 'layer' && <LayerInspectorTab />}
			{panelId === 'refs' && <RefsBrandTab />}
			{panelId === 'scopes' && <ScopesPanel docked />}
			{panelId === 'models' && <ModelsBiblePanel />}
			{panelId === 'shoot-session' && <ShootSessionPanel />}
			{panelId === 'grading' && <DarkroomGradingPanel />}
		</div>
	)
}
