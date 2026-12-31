// Select / Move Tool Options
// --------------------------
// Description: Alignment, distribution, flip, center, Pathfinder (10-Op + Compound Shape),
// Shape Builder (Shift+M), Compound Path (Ctrl+8), Clipping Mask (Ctrl+7), and transform readout.

import {
	AlignCenterHorizontal,
	AlignCenterVertical,
	AlignEndHorizontal,
	AlignEndVertical,
	AlignHorizontalSpaceAround,
	AlignStartHorizontal,
	AlignStartVertical,
	AlignVerticalSpaceAround,
	ArrowUpRight,
	Magnet,
	Sparkles,
	Ungroup
} from 'lucide-react'
import { useT, useTr } from '../../../lib/i18n'
import { normalizeSelectedIds } from '../../../lib/layerSelection'
import { getPdfSourceEntry } from '../../../lib/pdfSourceCache'
import {
	collectVectorSceneLeafTargets,
	findVectorNodeById,
	getPrimaryVectorNodeColor,
	isVectorCapableLayer,
	isVectorGroupLayer,
	resolveLayerVectorScene
} from '../../../lib/vector'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { LayerActionIcon, ToolSubIcon } from '../StudioIcons'
import { VECTOR_BOOLEAN_OPS, VECTOR_PATHFINDER_OPS } from '../toolVariants'
import { OptionsMorePopover } from './OptionsMorePopover'

export function SelectOptions() {
	const tr = useTr()
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const rawSelectedIds = useStudioStore((s) => s.selectedLayerIds)
	const selectedVectorTargets = useStudioStore((s) => s.selectedVectorTargets)
	const snapEnabled = useStudioStore((s) => s.snapEnabled)
	const shapeBuilderActive = useStudioStore((s) => s.shapeBuilderActive)
	const setSnapEnabled = useStudioStore((s) => s.setSnapEnabled)
	const toggleShapeBuilder = useStudioStore((s) => s.toggleShapeBuilder)
	const alignSelectedLayers = useStudioStore((s) => s.alignSelectedLayers)
	const distributeSelectedLayers = useStudioStore((s) => s.distributeSelectedLayers)
	const centerLayers = useStudioStore((s) => s.centerLayers)
	const flipLayers = useStudioStore((s) => s.flipLayers)
	const applyVectorBoolean = useStudioStore((s) => s.applyVectorBoolean)
	const expandCompoundShape = useStudioStore((s) => s.expandCompoundShape)
	const makeCompoundPath = useStudioStore((s) => s.makeCompoundPath)
	const releaseCompoundPath = useStudioStore((s) => s.releaseCompoundPath)
	const makeVectorClippingMask = useStudioStore((s) => s.makeVectorClippingMask)
	const releaseVectorClippingMask = useStudioStore((s) => s.releaseVectorClippingMask)
	const recolorSelectedVectorTargets = useStudioStore((s) => s.recolorSelectedVectorTargets)
	const extractVectorNodeToLayer = useStudioStore((s) => s.extractVectorNodeToLayer)
	const ungroupSelectedTarget = useStudioStore((s) => s.ungroupSelectedTarget)
	const makeVectorBlend = useStudioStore((s) => s.makeVectorBlend)
	const replaceVectorBlendSpine = useStudioStore((s) => s.replaceVectorBlendSpine)
	const makeVectorIntertwine = useStudioStore((s) => s.makeVectorIntertwine)
	const setRecolorDialogOpen = useStudioStore((s) => s.setRecolorDialogOpen)
	const setImageTracePanelOpen = useStudioStore((s) => s.setImageTracePanelOpen)
	const setTransformEachDialogOpen = useStudioStore((s) => s.setTransformEachDialogOpen)
	const pdfRerendering = useStudioStore((s) => s.pdfRerendering)
	const rerenderPdfPageLayers = useStudioStore((s) => s.rerenderPdfPageLayers)

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const selectedPdfSource = selectedLayer?.pdfSource
	const canRerenderSelectedPdf = Boolean(
		selectedPdfSource && getPdfSourceEntry(selectedPdfSource.sourceId)
	)
	const docPdfPageCount = activeDoc.layers.filter((l) => Boolean(l.pdfSource)).length
	const selectedIds = normalizeSelectedIds(
		activeDoc.layers.map((l) => l.id),
		rawSelectedIds,
		activeDoc.selectedLayerId
	)

	const docLayerIdSet = new Set(activeDoc.layers.map((l) => l.id))
	const activeVectorTargets = selectedVectorTargets.filter((ref) => docLayerIdSet.has(ref.layerId))
	const nodeTargets = activeVectorTargets.filter(
		(ref): ref is { kind: 'node'; layerId: string; nodeId: string } => ref.kind === 'node'
	)
	const singleNodeTarget =
		activeVectorTargets.length === 1 && nodeTargets.length === 1 ? nodeTargets[0]! : null
	const vectorSelectedLayers = selectedIds
		.map((id) => activeDoc.layers.find((it) => it.id === id))
		.filter((l): l is NonNullable<typeof l> =>
			Boolean(l && !l.locked && isVectorCapableLayer(l, activeDoc.brandKit))
		)
	const vectorLayerSelectedCount = vectorSelectedLayers.length
	const singleVgrpHasMultipleLeaves =
		vectorLayerSelectedCount === 1 &&
		Boolean(vectorSelectedLayers[0]!.vectorScene) &&
		collectVectorSceneLeafTargets(vectorSelectedLayers[0]!).length >= 2
	const canPathfinder =
		activeVectorTargets.length >= 2 || vectorLayerSelectedCount >= 2 || singleVgrpHasMultipleLeaves
	const selectedLayersList = selectedIds
		.map((id) => activeDoc.layers.find((it) => it.id === id))
		.filter((l): l is NonNullable<typeof l> => Boolean(l))
	const selectedBlendLayer = selectedLayersList.find((l) => Boolean(l.vectorScene?.root.blendSpec))
	const selectedSpineCandidate =
		selectedBlendLayer && selectedLayersList.length === 2
			? selectedLayersList.find((l) => l.id !== selectedBlendLayer.id && Boolean(l.shapeSpec))
			: undefined
	const isCompoundShape = Boolean(selectedLayer?.vectorScene?.root.compoundOp)
	const isClippingGroup = Boolean(selectedLayer?.vectorScene?.root.isClippingGroup)
	const isCompoundPath = Boolean(
		selectedLayer?.shapeSpec?.path && selectedLayer.shapeSpec.path.subPaths.length >= 2
	)
	const canUngroupVector = Boolean(
		(selectedLayer && isVectorGroupLayer(selectedLayer) && !isClippingGroup && !isCompoundShape) ||
		(singleNodeTarget &&
			(() => {
				const l = activeDoc.layers.find((it) => it.id === singleNodeTarget.layerId)
				const sc = l ? resolveLayerVectorScene(l, activeDoc.brandKit) : null
				return sc
					? findVectorNodeById(sc.root, singleNodeTarget.nodeId)?.node.type === 'group'
					: false
			})())
	)
	const activeNodeSwatch = (() => {
		if (nodeTargets.length === 0) return '#c4681e'
		const first = nodeTargets[0]!
		const l = activeDoc.layers.find((it) => it.id === first.layerId)
		const sc = l ? resolveLayerVectorScene(l, activeDoc.brandKit) : null
		const found = sc ? findVectorNodeById(sc.root, first.nodeId) : null
		const raw = found ? getPrimaryVectorNodeColor(found.node) : null
		return raw && /^#[0-9a-f]{6}$/i.test(raw) ? raw : '#c4681e'
	})()

	return (
		<div className="flex items-center gap-1.5">
			{nodeTargets.length > 0 && (
				<div className="border-border-subtle bg-well/70 flex h-[22px] items-center gap-1 rounded border px-1.5 text-[10.5px]">
					<span className="text-accent font-mono font-semibold">
						{activeVectorTargets.length} obj{activeVectorTargets.length > 1 ? 's' : ''}
					</span>
					<input
						type="color"
						aria-label={tr('Vector object fill color')}
						title={tr('Recolor selected vector object fill')}
						value={activeNodeSwatch}
						onChange={(e) => recolorSelectedVectorTargets(e.target.value, 'fill', false)}
						onBlur={(e) => recolorSelectedVectorTargets(e.target.value, 'fill', true)}
						className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
					/>
					{singleNodeTarget && (
						<button
							type="button"
							title={tr('Promote vector object to standalone layer')}
							onClick={() =>
								extractVectorNodeToLayer(singleNodeTarget.layerId, singleNodeTarget.nodeId)
							}
							className="hover:bg-hover text-ink-muted hover:text-ink flex h-4 items-center gap-0.5 rounded px-1 text-[10px]"
						>
							<ArrowUpRight className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Promote')}</span>
						</button>
					)}
				</div>
			)}
			{canPathfinder && (
				<>
					<button
						type="button"
						aria-pressed={shapeBuilderActive}
						title={tr('Shape Builder (Shift+M) · Drag to merge regions, Alt+Click to erase')}
						onClick={toggleShapeBuilder}
						className={`flex h-[22px] items-center gap-1 rounded border px-1.5 text-[10.5px] whitespace-nowrap ${
							shapeBuilderActive
								? 'bg-accent-soft text-accent border-transparent font-medium'
								: 'border-border-subtle hover:bg-hover text-ink'
						}`}
					>
						<ToolSubIcon icon="shape-builder" className="h-3.5 w-3.5" />
						<span>{tr('Builder')}</span>
					</button>
					<div
						className="ds-segmented"
						role="group"
						aria-label={tr('Pathfinder boolean operations')}
					>
						{VECTOR_BOOLEAN_OPS.map((op) => (
							<button
								key={op.id}
								type="button"
								title={`Pathfinder: ${op.label}`}
								onClick={(e) => applyVectorBoolean(op.id, undefined, { compound: e.altKey })}
								className="ds-segmented-btn gap-1 px-1.5 text-[10.5px]"
							>
								<ToolSubIcon icon={op.icon} className="h-3.5 w-3.5" />
								<span className="hidden 2xl:inline">{op.short}</span>
							</button>
						))}
					</div>
					<OptionsMorePopover
						label="Pathfinder"
						title={tr(
							'Divide, Trim, Merge, Crop, Outline, Minus Back, Compound Path & Clipping Mask'
						)}
						widthClassName="w-[236px]"
					>
						<div className="space-y-2 text-[11px]">
							<span className="text-ink-faint block text-[9.5px] font-semibold tracking-wide uppercase">
								{tr('Pathfinder')}
							</span>
							<div className="grid grid-cols-2 gap-1">
								{VECTOR_PATHFINDER_OPS.map((op) => (
									<button
										key={op.id}
										type="button"
										title={op.label}
										onClick={() => applyVectorBoolean(op.id)}
										className="border-border-subtle bg-panel hover:bg-hover flex h-6 items-center gap-1.5 rounded border px-2 text-left text-[10.5px]"
									>
										<ToolSubIcon icon={op.icon} className="h-3.5 w-3.5 shrink-0" />
										<span className="truncate">{op.short}</span>
									</button>
								))}
							</div>
							<div className="border-border-subtle space-y-1 border-t pt-2">
								<span className="text-ink-faint block text-[9.5px] font-semibold tracking-wide uppercase">
									{tr('Live Compound & Mask')}
								</span>
								<div className="grid grid-cols-2 gap-1">
									<button
										type="button"
										title={tr(
											'Non-destructive live Unite Compound Shape (Alt+Click any Shape Mode)'
										)}
										onClick={() => applyVectorBoolean('unite', undefined, { compound: true })}
										className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
									>
										{tr('Live Unite')}
									</button>
									<button
										type="button"
										title={tr('Non-destructive live Subtract Compound Shape')}
										onClick={() => applyVectorBoolean('subtract', undefined, { compound: true })}
										className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
									>
										{tr('Live Subtract')}
									</button>
								</div>
								<button
									type="button"
									onClick={() => makeCompoundPath()}
									className="border-border-subtle bg-panel hover:bg-hover flex h-6 w-full items-center justify-between rounded border px-2 text-[10.5px]"
								>
									<span>{tr('Compound Path')}</span>
									<span className="text-ink-faint font-mono text-[9.5px]">Ctrl+8</span>
								</button>
								<button
									type="button"
									onClick={() => makeVectorClippingMask()}
									className="border-border-subtle bg-panel hover:bg-hover flex h-6 w-full items-center justify-between rounded border px-2 text-[10.5px]"
								>
									<span>{tr('Clipping Mask')}</span>
									<span className="text-ink-faint font-mono text-[9.5px]">Ctrl+7</span>
								</button>
								<button
									type="button"
									onClick={() => makeVectorBlend()}
									className="border-border-subtle bg-panel hover:bg-hover flex h-6 w-full items-center justify-between rounded border px-2 text-[10.5px]"
								>
									<span>{tr('Make Blend (Steps)')}</span>
									<span className="text-ink-faint font-mono text-[9.5px]">W</span>
								</button>
								<button
									type="button"
									onClick={() => makeVectorIntertwine()}
									className="border-border-subtle bg-panel hover:bg-hover flex h-6 w-full items-center justify-between rounded border px-2 text-[10.5px]"
								>
									<span>{tr('Intertwine (Auto-Weave)')}</span>
									<span className="text-ink-faint font-mono text-[9.5px]">{tr('Weave')}</span>
								</button>
								{selectedBlendLayer && selectedSpineCandidate && (
									<button
										type="button"
										onClick={() =>
											replaceVectorBlendSpine(selectedBlendLayer.id, selectedSpineCandidate.id)
										}
										className="border-border-subtle bg-accent-soft text-accent flex h-6 w-full items-center justify-between rounded border px-2 text-[10.5px] font-medium"
									>
										<span>{tr('Replace Blend Spine')}</span>
									</button>
								)}
								<button
									type="button"
									onClick={() => setTransformEachDialogOpen(true)}
									className="border-border-subtle bg-panel hover:bg-hover flex h-6 w-full items-center justify-between rounded border px-2 text-[10.5px]"
								>
									<span>{tr('Transform Each…')}</span>
									<span className="text-ink-faint font-mono text-[9.5px]">Alt+Shift+Ctrl+D</span>
								</button>
							</div>
						</div>
					</OptionsMorePopover>
				</>
			)}
			{isCompoundShape && selectedLayer && (
				<button
					type="button"
					onClick={() => expandCompoundShape(selectedLayer.id)}
					title={tr('Bake live Compound Shape into a permanent editable Bézier path')}
					className="bg-accent-soft text-accent flex h-[22px] items-center gap-1 rounded px-2 text-[11px] font-medium whitespace-nowrap"
				>
					<Sparkles className="h-3 w-3" aria-hidden="true" />
					<span>{tr('Expand')}</span>
				</button>
			)}
			{isClippingGroup && selectedLayer && (
				<button
					type="button"
					onClick={() => releaseVectorClippingMask(selectedLayer.id)}
					title={tr('Release Vector Clipping Mask (Alt+Ctrl+7)')}
					className="hover:bg-hover border-border-subtle flex h-[22px] items-center gap-1 rounded border px-2 text-[11px] whitespace-nowrap"
				>
					<Ungroup className="h-3 w-3" aria-hidden="true" />
					<span>{tr('Release Clip')}</span>
				</button>
			)}
			{isCompoundPath && selectedLayer && (
				<button
					type="button"
					onClick={() => releaseCompoundPath(selectedLayer.id)}
					title={tr('Release Compound Path into separate shapes (Alt+Shift+Ctrl+8)')}
					className="hover:bg-hover border-border-subtle flex h-[22px] items-center gap-1 rounded border px-2 text-[11px] whitespace-nowrap"
				>
					<Ungroup className="h-3 w-3" aria-hidden="true" />
					<span>{tr('Release Path')}</span>
				</button>
			)}
			{canUngroupVector && (
				<button
					type="button"
					onClick={() => ungroupSelectedTarget()}
					title={tr('Ungroup Vector Group (Ctrl+Shift+G)')}
					className="hover:bg-hover border-border-subtle flex h-[22px] items-center gap-1 rounded border px-1.5 text-[11px] whitespace-nowrap"
				>
					<Ungroup className="h-3 w-3" aria-hidden="true" />
					<span>{t('ungroup')}</span>
				</button>
			)}
			{selectedLayer && isVectorCapableLayer(selectedLayer, activeDoc.brandKit) && (
				<button
					type="button"
					title={tr('Recolor Artwork (Harmony Wheel & Brand Kit Palette)')}
					onClick={() => setRecolorDialogOpen(true)}
					className="hover:bg-hover border-border-subtle flex h-[22px] items-center gap-1 rounded border px-1.5 text-[10.5px] whitespace-nowrap"
				>
					<ToolSubIcon icon="recolor-artwork" className="h-3.5 w-3.5" />
					<span>{tr('Recolor')}</span>
				</button>
			)}
			{selectedLayer &&
				selectedLayer.srcDataUrl &&
				!isVectorCapableLayer(selectedLayer, activeDoc.brandKit) &&
				selectedLayer.kind !== 'text' && (
					<button
						type="button"
						title={tr('Image Trace (Vectorize Raster / Centerline Sketch)')}
						onClick={() => setImageTracePanelOpen(true)}
						className="hover:bg-hover border-border-subtle flex h-[22px] items-center gap-1 rounded border px-1.5 text-[10.5px] whitespace-nowrap"
					>
						<ToolSubIcon icon="image-trace" className="h-3.5 w-3.5" />
						<span>{tr('Trace…')}</span>
					</button>
				)}
			{canRerenderSelectedPdf && selectedPdfSource && (
				<div
					role="group"
					aria-label={tr('PDF page render quality')}
					className="border-border-subtle bg-well/70 flex h-[22px] items-center gap-1 rounded border px-1 text-[10.5px]"
				>
					<span className="text-ink-muted pl-0.5 text-[10px]">PDF</span>
					<select
						id="select-pdf-page-dpi"
						name="selectPdfPageDpi"
						aria-label={tr('Re-render PDF page DPI')}
						title={tr('Re-render this PDF page in-place at a different DPI')}
						disabled={pdfRerendering}
						value={
							[72, 150, 300, 600].includes(selectedPdfSource.dpi) ? selectedPdfSource.dpi : 150
						}
						onChange={(e) => void rerenderPdfPageLayers('selected', Number(e.target.value))}
						className="font-mono-num bg-surface border-border-subtle h-4.5 rounded border px-1 text-[10px]"
					>
						<option value={72}>{tr('72 DPI')}</option>
						<option value={150}>{tr('150 DPI')}</option>
						<option value={300}>{tr('300 DPI')}</option>
						<option value={600}>{tr('600 DPI')}</option>
					</select>
					{docPdfPageCount > 1 && (
						<button
							type="button"
							disabled={pdfRerendering}
							title={`Apply ${selectedPdfSource.dpi} DPI to all ${docPdfPageCount} PDF pages`}
							onClick={() => void rerenderPdfPageLayers('all-pages', selectedPdfSource.dpi)}
							className="hover:bg-hover text-ink-muted hover:text-ink rounded px-1 text-[10px] whitespace-nowrap disabled:opacity-40"
						>
							{pdfRerendering ? '…' : tr('All')}
						</button>
					)}
				</div>
			)}
			{selectedIds.length > 0 && (
				<>
					<div className="ds-segmented">
						<button
							type="button"
							className="ds-chrome-toggle"
							title={t('alignLeft')}
							aria-label={t('alignLeft')}
							onClick={() => alignSelectedLayers('left')}
						>
							<AlignStartVertical className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							className="ds-chrome-toggle"
							title={t('alignCenterH')}
							aria-label={t('alignCenterH')}
							onClick={() => alignSelectedLayers('center-h')}
						>
							<AlignCenterVertical className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							className="ds-chrome-toggle"
							title={t('alignRight')}
							aria-label={t('alignRight')}
							onClick={() => alignSelectedLayers('right')}
						>
							<AlignEndVertical className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							className="ds-chrome-toggle"
							title={t('alignTop')}
							aria-label={t('alignTop')}
							onClick={() => alignSelectedLayers('top')}
						>
							<AlignStartHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							className="ds-chrome-toggle"
							title={t('alignCenterV')}
							aria-label={t('alignCenterV')}
							onClick={() => alignSelectedLayers('center-v')}
						>
							<AlignCenterHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							className="ds-chrome-toggle"
							title={t('alignBottom')}
							aria-label={t('alignBottom')}
							onClick={() => alignSelectedLayers('bottom')}
						>
							<AlignEndHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							disabled={selectedIds.length < 3}
							className="ds-chrome-toggle disabled:opacity-35"
							title={t('distributeH')}
							aria-label={t('distributeH')}
							onClick={() => distributeSelectedLayers('h')}
						>
							<AlignHorizontalSpaceAround className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							disabled={selectedIds.length < 3}
							className="ds-chrome-toggle disabled:opacity-35"
							title={t('distributeV')}
							aria-label={t('distributeV')}
							onClick={() => distributeSelectedLayers('v')}
						>
							<AlignVerticalSpaceAround className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					</div>
					<button
						type="button"
						onClick={() => flipLayers(selectedIds, 'h')}
						title={t('flipH')}
						aria-label={t('flipH')}
						className="hover:bg-hover border-border-subtle flex h-[22px] items-center justify-center rounded border px-1.5"
					>
						<LayerActionIcon name="flip-h" className="h-3.5 w-3.5" />
					</button>
					<button
						type="button"
						onClick={() => flipLayers(selectedIds, 'v')}
						title={t('flipV')}
						aria-label={t('flipV')}
						className="hover:bg-hover border-border-subtle flex h-[22px] items-center justify-center rounded border px-1.5"
					>
						<LayerActionIcon name="flip-v" className="h-3.5 w-3.5" />
					</button>
					<button
						type="button"
						onClick={() => centerLayers(selectedIds)}
						className="hover:bg-hover border-border-subtle flex h-[22px] items-center gap-1 rounded border px-1.5 text-[11px] whitespace-nowrap"
					>
						<LayerActionIcon name="center" className="h-3.5 w-3.5" />
						<span>{t('optCenter')}</span>
					</button>
				</>
			)}
			<button
				type="button"
				aria-pressed={snapEnabled}
				onClick={() => setSnapEnabled(!snapEnabled)}
				title={tr('Smart Guides & Magnetic Snapping (hold Alt while dragging to bypass)')}
				className={`flex h-[22px] items-center gap-1 rounded border px-1.5 text-[11px] whitespace-nowrap ${
					snapEnabled
						? 'bg-accent-soft text-accent-ink border-transparent font-medium'
						: 'border-border-subtle hover:bg-hover text-ink-muted'
				}`}
			>
				<Magnet className="h-3 w-3" aria-hidden="true" />
				<span>{t('optSnap')}</span>
			</button>
			{selectedLayer && selectedIds.length === 1 && (
				<span className="text-ink-muted font-mono-num hidden text-[10px] whitespace-nowrap lg:inline">
					X:{Math.round(selectedLayer.x)} Y:{Math.round(selectedLayer.y)} ·{' '}
					{Math.round(selectedLayer.width * Math.abs(selectedLayer.scaleX))}×
					{Math.round(selectedLayer.height * Math.abs(selectedLayer.scaleY))} ·{' '}
					{Math.round(selectedLayer.rotation)}°
				</span>
			)}
		</div>
	)
}
