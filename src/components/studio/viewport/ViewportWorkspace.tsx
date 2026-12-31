// Multi-Pane Split & Floating Document Workspace Stage
// ----------------------------------------------------
// Description: Renders ImageLab's central canvas stage with Hybrid AppBar/per-pane tabs,
// recursive resizable binary splits (2-Up / 3-Up / 2x2 Grid), in-app floating document
// windows, and safe recovery UI when all views are popped out to external OS windows.

import { AppWindow, GripVertical, Minimize2 } from 'lucide-react'
import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
	isSinglePaneMode,
	type FloatingDocWindow,
	type ViewportNode,
	type ViewportPaneNode
} from '../../../lib/viewportLayout'
import { useShootStore } from '../../../store/shootStore'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { ShootContactSheet } from '../ShootLibraryBar'
import { SpriteForgeStage } from '../sprite-forge/SpriteForgeStage'
import { TetherLiveViewStage } from '../TetherLiveViewStage'
import { Viewport } from '../Viewport'
import { BatchGridStage } from './BatchGridStage'
import { DocumentTabStrip } from './DocumentTabStrip'
import { useTr } from '../../../lib/i18n'

function ShootCompareStage({ primaryDocId }: { primaryDocId: string }) {
	const tr = useTr()
	const documents = useStudioStore((s) => s.documents)
	const activeDoc = useStudioStore(
		(s) => s.documents.find((d) => d.id === primaryDocId) ?? getActiveDocument(s)
	)
	const shootCompareItemId = useStudioStore((s) => s.shootCompareItemId)
	const setShootCompareItemId = useStudioStore((s) => s.setShootCompareItemId)
	const setShootStageMode = useStudioStore((s) => s.setShootStageMode)
	const shootItems = useShootStore((s) => s.items)
	const openShootItem = useShootStore((s) => s.openShootItem)

	const siblingDocs = documents.filter((d) => d.id !== activeDoc.id)
	const compareItem =
		shootItems.find((i) => i.id === shootCompareItemId) ??
		shootItems.find((i) => i.flag === 'pick') ??
		shootItems[0] ??
		null
	const compareDoc = siblingDocs[0] ?? null
	const activeUnlitLayer = [...activeDoc.layers].reverse().find((l) => l.srcDataUrl)

	return (
		<div className="bg-well absolute inset-0 z-20 flex flex-col overflow-hidden">
			<div className="bg-toolbar border-border-subtle flex h-7 shrink-0 items-center justify-between border-b px-2.5 text-[10.5px] select-none">
				<span className="font-semibold">
					{tr('2-Up Compare ·')} {activeDoc.name}
				</span>
				<div className="flex items-center gap-2">
					{shootItems.length > 0 && (
						<select
							id="shoot-compare-candidate"
							name="shootCompareCandidate"
							aria-label={tr('Comparison candidate')}
							value={compareItem?.id ?? ''}
							onChange={(e) => setShootCompareItemId(e.target.value || null)}
							className="bg-surface border-border-subtle h-5 rounded border px-1.5 text-[10px]"
						>
							{shootItems.map((it) => (
								<option key={it.id} value={it.id}>
									{it.name} {it.rating > 0 ? `(${it.rating}★)` : ''}
								</option>
							))}
						</select>
					)}
					<button
						type="button"
						onClick={() => setShootStageMode('loupe')}
						className="border-border-subtle bg-surface hover:bg-hover h-5 rounded border px-2 text-[10px]"
					>
						{tr('Exit Compare')}
					</button>
				</div>
			</div>

			<div className="grid min-h-0 flex-1 grid-cols-2 divide-x overflow-hidden">
				<div className="relative flex min-h-0 min-w-0 overflow-hidden">
					<Viewport paneId="pane-compare-left" docId={activeDoc.id} isActivePane />
				</div>
				<div className="border-border-subtle bg-well relative flex min-h-0 min-w-0 flex-col items-center justify-center overflow-hidden p-3">
					{compareDoc ? (
						<Viewport paneId="pane-compare-right" docId={compareDoc.id} isActivePane={false} />
					) : compareItem?.thumbUrl ? (
						<div className="flex h-full w-full flex-col items-center justify-center gap-2">
							<img
								src={compareItem.thumbUrl}
								alt={compareItem.name}
								className="max-h-[85%] max-w-full rounded object-contain shadow"
							/>
							<button
								type="button"
								onClick={() => void openShootItem(compareItem.id)}
								className="ds-btn ds-btn-secondary h-6 px-2.5 text-[10.5px]"
							>
								{tr('Load')} {compareItem.name} {tr('into Loupe')}
							</button>
						</div>
					) : activeUnlitLayer?.srcDataUrl ? (
						<div className="flex h-full w-full flex-col items-center justify-center gap-1.5">
							<span className="bg-panel border-border-subtle text-ink-muted rounded border px-2 py-0.5 font-mono text-[9.5px]">
								{tr('Original Ungraded Source')}
							</span>
							<img
								src={activeUnlitLayer.srcDataUrl}
								alt={tr('Original ungraded source')}
								className="max-h-[86%] max-w-full rounded object-contain shadow"
							/>
						</div>
					) : (
						<span className="text-ink-muted text-xs">
							{tr('Open a second shot or folder to compare.')}
						</span>
					)}
				</div>
			</div>
		</div>
	)
}

function ViewportPaneView({
	pane,
	singlePaneMode
}: {
	pane: ViewportPaneNode
	singlePaneMode: boolean
}) {
	const tr = useTr()
	const activePaneId = useStudioStore((s) => s.viewportLayout.activePaneId)
	const workspaceMode = useStudioStore((s) => s.workspaceMode)
	const generateStageMode = useStudioStore((s) => s.generateStageMode)
	const shootStageMode = useStudioStore((s) => s.shootStageMode)
	const detachedViewCount = useStudioStore((s) =>
		s.viewportLayout.detached.reduce((n, d) => n + (d.kind === 'view' ? 1 : 0), 0)
	)
	const focusViewportPane = useStudioStore((s) => s.focusViewportPane)
	const bringAllDetachedWindowsHome = useStudioStore((s) => s.bringAllDetachedWindowsHome)
	const [paneZoom, setPaneZoom] = useState(0.65)

	const isActive = pane.id === activePaneId
	const activeTab = pane.tabs.find((t) => t.viewId === pane.activeViewId) ?? pane.tabs[0] ?? null

	if (!activeTab) {
		return (
			<div
				data-doc-pane={pane.id}
				className="bg-well border-border-subtle relative flex h-full min-h-0 w-full flex-1 flex-col items-center justify-center gap-3 rounded border p-6 text-center select-none"
			>
				<AppWindow className="text-accent h-7 w-7 opacity-80" aria-hidden="true" />
				<div className="space-y-1">
					<div className="text-ink text-xs font-semibold">
						{detachedViewCount > 0
							? `${detachedViewCount} view${detachedViewCount > 1 ? 's' : ''} open in external window`
							: tr('All views floating')}
					</div>
				</div>
				{detachedViewCount > 0 && (
					<button
						type="button"
						onClick={() => void bringAllDetachedWindowsHome()}
						className="ds-btn ds-btn-secondary h-7 px-3 text-xs"
					>
						{tr('Bring Views Back to Main')}
					</button>
				)}
				<ShootContactSheet />
			</div>
		)
	}

	return (
		<div
			data-doc-pane={pane.id}
			onPointerDown={() => {
				if (!isActive) focusViewportPane(pane.id, activeTab.viewId)
			}}
			className={`relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded border ${
				!singlePaneMode && isActive ? 'border-border-strong' : 'border-border-subtle'
			}`}
		>
			{!singlePaneMode && (
				<div className="bg-toolbar border-border-subtle flex h-[28px] shrink-0 items-end justify-between border-b select-none">
					<DocumentTabStrip
						variant="pane"
						paneId={pane.id}
						tabs={pane.tabs}
						activeViewId={activeTab.viewId}
						isActivePane={isActive}
						paneZoom={paneZoom}
						onActivateView={(viewId) => focusViewportPane(pane.id, viewId)}
					/>
				</div>
			)}

			<div className="relative flex min-h-0 flex-1 overflow-hidden">
				<Viewport
					key={activeTab.viewId}
					paneId={pane.id}
					docId={activeTab.docId}
					isActivePane={isActive}
					channelOverride={activeTab.channelOverride ?? null}
					onFocusPane={() => focusViewportPane(pane.id, activeTab.viewId)}
					onZoomChange={setPaneZoom}
				/>
				{isActive && workspaceMode === 'generate' && generateStageMode === 'batch' && (
					<div className="absolute inset-0 z-30 flex overflow-hidden">
						<BatchGridStage />
					</div>
				)}
				{isActive && workspaceMode === 'generate' && generateStageMode === 'pixel' && (
					<div className="absolute inset-0 z-30 flex overflow-hidden">
						<SpriteForgeStage />
					</div>
				)}
				{isActive && workspaceMode === 'shoot' && shootStageMode === 'compare' && (
					<ShootCompareStage primaryDocId={activeTab.docId} />
				)}
				{isActive && workspaceMode === 'shoot' && shootStageMode === 'liveview' && (
					<TetherLiveViewStage />
				)}
				{isActive && (
					<ShootContactSheet
						forceVisible={workspaceMode === 'shoot' && shootStageMode === 'grid'}
					/>
				)}
			</div>
		</div>
	)
}

function SplitNodeView({ node, singlePaneMode }: { node: ViewportNode; singlePaneMode: boolean }) {
	const tr = useTr()
	const resizeViewportSplit = useStudioStore((s) => s.resizeViewportSplit)
	const containerRef = useRef<HTMLDivElement>(null)

	if (node.kind === 'pane') {
		return <ViewportPaneView pane={node} singlePaneMode={singlePaneMode} />
	}

	const isRow = node.direction === 'row'

	const startSplitResize = (e: ReactPointerEvent<HTMLDivElement>) => {
		e.preventDefault()
		const container = containerRef.current
		if (!container) return
		const rect = container.getBoundingClientRect()
		const onMove = (ev: PointerEvent) => {
			const nextRatio = isRow
				? (ev.clientX - rect.left) / Math.max(1, rect.width)
				: (ev.clientY - rect.top) / Math.max(1, rect.height)
			resizeViewportSplit(node.id, nextRatio)
		}
		const onUp = () => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
	}

	return (
		<div
			ref={containerRef}
			className={`flex min-h-0 min-w-0 flex-1 overflow-hidden ${isRow ? 'flex-row' : 'flex-col'}`}
		>
			<div
				style={{ flexGrow: node.ratio, flexBasis: 0 }}
				className="flex min-h-0 min-w-0 overflow-hidden"
			>
				<SplitNodeView node={node.first} singlePaneMode={false} />
			</div>
			<div
				role="separator"
				aria-orientation={isRow ? 'vertical' : 'horizontal'}
				aria-label={tr('Resize document split')}
				onPointerDown={startSplitResize}
				className={`bg-border-subtle hover:bg-accent/70 shrink-0 transition-colors ${
					isRow ? 'mx-0.5 w-[4px] cursor-col-resize' : 'my-0.5 h-[4px] cursor-row-resize'
				}`}
			/>
			<div
				style={{ flexGrow: 1 - node.ratio, flexBasis: 0 }}
				className="flex min-h-0 min-w-0 overflow-hidden"
			>
				<SplitNodeView node={node.second} singlePaneMode={false} />
			</div>
		</div>
	)
}

function FloatingDocWindowCard({ win }: { win: FloatingDocWindow }) {
	const tr = useTr()
	const activePaneId = useStudioStore((s) => s.viewportLayout.activePaneId)
	const focusViewportPane = useStudioStore((s) => s.focusViewportPane)
	const updateFloatingDocWindow = useStudioStore((s) => s.updateFloatingDocWindow)
	const bringFloatingDocToFront = useStudioStore((s) => s.bringFloatingDocToFront)
	const arrangeDocuments = useStudioStore((s) => s.arrangeDocuments)
	const [paneZoom, setPaneZoom] = useState(0.5)

	const isActive = win.id === activePaneId
	const activeTab = win.tabs.find((t) => t.viewId === win.activeViewId) ?? win.tabs[0] ?? null
	if (!activeTab) return null

	const startMove = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (e.button !== 0) return
		e.preventDefault()
		bringFloatingDocToFront(win.id)
		const startX = e.clientX
		const startY = e.clientY
		const origX = win.x
		const origY = win.y
		const onMove = (ev: PointerEvent) => {
			updateFloatingDocWindow(win.id, {
				x: Math.max(8, Math.min(window.innerWidth - 160, origX + (ev.clientX - startX))),
				y: Math.max(44, Math.min(window.innerHeight - 96, origY + (ev.clientY - startY)))
			})
		}
		const onUp = () => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
	}

	const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (e.button !== 0) return
		e.preventDefault()
		e.stopPropagation()
		bringFloatingDocToFront(win.id)
		const startX = e.clientX
		const startY = e.clientY
		const origW = win.width
		const origH = win.height
		const onMove = (ev: PointerEvent) => {
			updateFloatingDocWindow(win.id, {
				width: origW + (ev.clientX - startX),
				height: origH + (ev.clientY - startY)
			})
		}
		const onUp = () => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
	}

	return (
		<section
			onPointerDown={() => focusViewportPane(win.id, activeTab.viewId)}
			style={{
				left: win.x,
				top: win.y,
				width: win.width,
				height: win.height,
				zIndex: win.zIndex
			}}
			className={`floating-panel fixed flex flex-col overflow-hidden shadow-2xl ${
				isActive ? 'border-border-strong' : 'border-border-strong'
			}`}
		>
			<div className="bg-toolbar border-border-subtle flex h-[28px] shrink-0 items-center border-b select-none">
				<div
					title={tr('Drag to move floating document window')}
					onPointerDown={startMove}
					className="text-ink-faint hover:text-ink flex h-full w-5 shrink-0 cursor-move items-center justify-center"
				>
					<GripVertical className="h-3 w-3" aria-hidden="true" />
				</div>
				<DocumentTabStrip
					variant="floating"
					paneId={win.id}
					tabs={win.tabs}
					activeViewId={activeTab.viewId}
					isActivePane={isActive}
					paneZoom={paneZoom}
					showNewButton={false}
					onActivateView={(viewId) => focusViewportPane(win.id, viewId)}
				/>
				<button
					type="button"
					title={tr('Consolidate all views back to tabs')}
					aria-label={tr('Consolidate all views to tabs')}
					onClick={() => arrangeDocuments('consolidate')}
					className="hover:bg-hover text-ink-muted hover:text-ink mr-1 rounded p-0.5"
				>
					<Minimize2 className="h-3 w-3" aria-hidden="true" />
				</button>
			</div>

			<div className="relative flex min-h-0 flex-1 overflow-hidden">
				<Viewport
					key={activeTab.viewId}
					paneId={win.id}
					docId={activeTab.docId}
					isActivePane={isActive}
					channelOverride={activeTab.channelOverride ?? null}
					onFocusPane={() => focusViewportPane(win.id, activeTab.viewId)}
					onZoomChange={setPaneZoom}
				/>

				<div
					role="separator"
					aria-label={tr('Resize floating document window')}
					onPointerDown={startResize}
					className="absolute right-0 bottom-0 z-20 h-4 w-4 cursor-nwse-resize"
				>
					<svg viewBox="0 0 12 12" className="text-ink-faint/70 h-4 w-4" aria-hidden="true">
						<path d="M10 4L4 10M10 8L8 10" stroke="currentColor" strokeWidth="1.2" />
					</svg>
				</div>
			</div>
		</section>
	)
}

export function ViewportWorkspace() {
	const viewportLayout = useStudioStore((s) => s.viewportLayout)
	const singlePane = isSinglePaneMode(viewportLayout)

	return (
		<div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
			<SplitNodeView node={viewportLayout.root} singlePaneMode={singlePane} />
			{viewportLayout.floating.map((win) => (
				<FloatingDocWindowCard key={win.id} win={win} />
			))}
		</div>
	)
}
