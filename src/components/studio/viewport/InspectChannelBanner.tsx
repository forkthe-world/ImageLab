// Floating Channel Inspection Banner
// ----------------------------------
// Description: Live pixel diagnostics, perception map alignment controls, and one-click
// segmentation mask extraction when inspecting Normals, Depth, Alpha, Mask, or Segmentation.

import { AlertTriangle, Eye, RefreshCw, Sparkles, X } from 'lucide-react'
import { useState, type RefObject } from 'react'
import { useT, useTr } from '../../../lib/i18n'
import {
	computeAspectFitTransform,
	DEFAULT_PERCEPTION_TRANSFORM,
	isIdentityPerceptionTransform
} from '../../../lib/perceptionAlign'
import { estimateRequestCost, formatUsd } from '../../../lib/pricing'
import type { Layer, PerceptionUvTransform, StudioDocument, ViewChannel } from '../../../lib/types'
import type { ImageLabCompositor, InspectPixelSample } from '../../../lib/webgl/compositor'
import { useStudioStore } from '../../../store/studioStore'
import { StudioSlider } from '../StudioSlider'

export interface InspectChannelBannerProps {
	activeDoc: StudioDocument
	selectedLayer: Layer | undefined
	viewChannel: Exclude<ViewChannel, 'composite'>
	compositorRef: RefObject<ImageLabCompositor | null>
	inspectSample: InspectPixelSample | null
	hasBusyJob: boolean
}

export function InspectChannelBanner({
	activeDoc,
	selectedLayer,
	viewChannel,
	compositorRef,
	inspectSample,
	hasBusyJob
}: InspectChannelBannerProps) {
	const tr = useTr()
	const t = useT()
	const [showAlignBar, setShowAlignBar] = useState(false)
	const [aligning, setAligning] = useState(false)

	const inspectSoloSelected = useStudioStore((s) => s.inspectSoloSelected)
	const inspectOverlayOpacity = useStudioStore((s) => s.inspectOverlayOpacity)
	const depthColormap = useStudioStore((s) => s.depthColormap)
	const normalDiagOverlay = useStudioStore((s) => s.normalDiagOverlay)
	const segPickAction = useStudioStore((s) => s.segPickAction)

	const setViewChannel = useStudioStore((s) => s.setViewChannel)
	const setInspectSoloSelected = useStudioStore((s) => s.setInspectSoloSelected)
	const setInspectOverlayOpacity = useStudioStore((s) => s.setInspectOverlayOpacity)
	const setDepthColormap = useStudioStore((s) => s.setDepthColormap)
	const setNormalDiagOverlay = useStudioStore((s) => s.setNormalDiagOverlay)
	const setSegPickAction = useStudioStore((s) => s.setSegPickAction)
	const updateRelight = useStudioStore((s) => s.updateRelight)
	const updatePerceptionTransform = useStudioStore((s) => s.updatePerceptionTransform)
	const autoAlignLayerPerception = useStudioStore((s) => s.autoAlignLayerPerception)
	const commitHistory = useStudioStore((s) => s.commitHistory)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)
	const generatePbrMap = useStudioStore((s) => s.generatePbrMap)

	const isPercChannel =
		viewChannel === 'normals' ||
		viewChannel === 'depth' ||
		viewChannel === 'segmentation' ||
		(viewChannel === 'albedo' && Boolean(selectedLayer?.perception.albedoDataUrl))
	const hasSelectedMap =
		viewChannel === 'alpha' ||
		viewChannel === 'albedo' ||
		(viewChannel === 'normals' && Boolean(selectedLayer?.perception.normalDataUrl)) ||
		(viewChannel === 'depth' && Boolean(selectedLayer?.perception.depthDataUrl)) ||
		(viewChannel === 'segmentation' && Boolean(selectedLayer?.perception.segmentationDataUrl)) ||
		(viewChannel === 'mask' && Boolean(selectedLayer?.maskDataUrl))
	const dimInfo =
		isPercChannel && hasSelectedMap && selectedLayer
			? (compositorRef.current?.getPerceptionDimensions(activeDoc, selectedLayer.id, viewChannel) ??
				null)
			: null
	const curXform: PerceptionUvTransform =
		viewChannel === 'normals'
			? (selectedLayer?.perception.normalTransform ?? DEFAULT_PERCEPTION_TRANSFORM)
			: viewChannel === 'depth'
				? (selectedLayer?.perception.depthTransform ?? DEFAULT_PERCEPTION_TRANSFORM)
				: viewChannel === 'segmentation'
					? (selectedLayer?.perception.segmentationTransform ?? DEFAULT_PERCEPTION_TRANSFORM)
					: DEFAULT_PERCEPTION_TRANSFORM
	const xformModified = !isIdentityPerceptionTransform(curXform)
	const alignRowOpen =
		isPercChannel &&
		hasSelectedMap &&
		Boolean(selectedLayer) &&
		(showAlignBar || Boolean(dimInfo?.ratioMismatch))

	const mapRegenCost = formatUsd(
		estimateRequestCost({
			resolution: '1K',
			layerCount: 1,
			effort: 'minimal',
			webSearch: false,
			promptChars: 140
		})
	)
	const canRegenerateChannel = Boolean(
		selectedLayer?.srcDataUrl &&
		(viewChannel === 'normals' ||
			viewChannel === 'depth' ||
			viewChannel === 'segmentation' ||
			viewChannel === 'albedo')
	)
	const handleRegenerateChannel = () => {
		if (!selectedLayer?.srcDataUrl || hasBusyJob) return
		if (viewChannel === 'albedo') {
			void generatePbrMap(selectedLayer.id, 'albedo', '1K')
			return
		}
		if (viewChannel === 'normals' || viewChannel === 'depth' || viewChannel === 'segmentation') {
			void executeAiAction({
				action: viewChannel,
				prompt: '',
				resolution: '1K',
				aspectRatio: activeDoc.aspectRatio,
				transparent: true,
				effort: 'minimal',
				webSearch: false,
				continueConversation: false,
				bytePreserveMask: false
			})
		}
	}

	return (
		<div
			className={`floating-panel absolute ${
				hasBusyJob ? 'top-[4.5rem]' : 'top-8'
			} left-1/2 z-20 flex max-w-[94%] -translate-x-1/2 flex-wrap items-center gap-2 px-3 py-1.5 text-[11px]`}
		>
			<div className="flex items-center gap-1.5">
				<Eye className="text-accent h-3.5 w-3.5 shrink-0" aria-hidden="true" />
				<span className="bg-accent-soft text-accent rounded px-1.5 py-0.5 font-semibold capitalize">
					{viewChannel === 'segmentation'
						? t('channelSeg')
						: viewChannel === 'albedo'
							? t('channelAlbedo')
							: viewChannel}
				</span>
				<span className="text-ink-muted max-w-[11rem] truncate">
					{inspectSoloSelected ? (selectedLayer?.name ?? '—') : t('inspectAllLayers')}
				</span>
			</div>

			{(() => {
				if (inspectSoloSelected && !hasSelectedMap) {
					const canGen = isPercChannel && Boolean(selectedLayer?.srcDataUrl)
					const genCost = formatUsd(
						estimateRequestCost({
							resolution: '1K',
							layerCount: 1,
							effort: 'minimal',
							webSearch: false,
							promptChars: 140
						})
					)
					return (
						<div className="flex items-center gap-1.5">
							<AlertTriangle className="text-amber h-3.5 w-3.5 shrink-0" aria-hidden="true" />
							<span className="text-amber font-medium">{t('noMapOnLayer')}</span>
							{canGen && !hasBusyJob && (
								<button
									type="button"
									onClick={() =>
										void executeAiAction({
											action: viewChannel as 'normals' | 'depth' | 'segmentation',
											prompt: '',
											resolution: '1K',
											aspectRatio: activeDoc.aspectRatio,
											transparent: true,
											effort: 'minimal',
											webSearch: false,
											continueConversation: false,
											bytePreserveMask: false
										})
									}
									className="bg-amber text-on-accent flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium"
								>
									<Sparkles className="h-3 w-3" aria-hidden="true" />
									<span>
										{t('generateMap')} (~{genCost})
									</span>
								</button>
							)}
						</div>
					)
				}

				if (!inspectSample) {
					return <span className="text-ink-faint font-mono-num">{t('hoverToInspect')}</span>
				}
				if (!inspectSample.inBounds) {
					return <span className="text-ink-faint font-mono-num">{t('mapOutOfBounds')}</span>
				}
				if (viewChannel === 'normals' && inspectSample.nx !== undefined) {
					const warn = (inspectSample.validity ?? 1) < 0.85
					return (
						<span className={`font-mono-num ${warn ? 'text-amber' : 'text-ink-muted'}`}>
							N({inspectSample.nx.toFixed(2)}, {inspectSample.ny!.toFixed(2)},{' '}
							{inspectSample.nz!.toFixed(2)}) · |N| {inspectSample.rawLen!.toFixed(2)} · α{' '}
							{Math.round(inspectSample.alpha * 100)}%
						</span>
					)
				}
				if (viewChannel === 'depth' && inspectSample.depth !== undefined) {
					return (
						<span className="font-mono-num text-ink-muted">
							{tr('Depth')} {inspectSample.depth.toFixed(2)} · α{' '}
							{Math.round(inspectSample.alpha * 100)}%
						</span>
					)
				}
				if (viewChannel === 'segmentation' && inspectSample.hex) {
					return (
						<span className="font-mono-num text-ink-muted flex items-center gap-1">
							<span
								className="border-border-strong inline-block h-2.5 w-2.5 rounded-sm border"
								style={{ backgroundColor: inspectSample.hex }}
							/>
							<span>
								{inspectSample.hex} · α {Math.round(inspectSample.alpha * 100)}%
							</span>
						</span>
					)
				}
				if (viewChannel === 'mask' && inspectSample.maskPct !== undefined) {
					return (
						<span className="font-mono-num text-ink-muted">
							{tr('Mask')} {inspectSample.maskPct}% (
							{inspectSample.maskMode === 'opacity' ? tr('Opacity') : tr('AI Edit')})
						</span>
					)
				}
				return (
					<span className="font-mono-num text-ink-muted">
						{tr('Alpha')} {Math.round(inspectSample.alpha * 100)}%
					</span>
				)
			})()}

			{viewChannel === 'albedo' &&
				selectedLayer?.srcDataUrl &&
				!selectedLayer.perception.albedoDataUrl &&
				!hasBusyJob && (
					<button
						type="button"
						onClick={() => void generatePbrMap(selectedLayer.id, 'albedo', '1K')}
						className="bg-amber text-on-accent flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium"
					>
						<Sparkles className="h-3 w-3" aria-hidden="true" />
						<span>{t('delightAiBtn')}</span>
					</button>
				)}

			{/* Quick toggles */}
			<div className="border-border-subtle flex items-center gap-1 border-l pl-2">
				{isPercChannel && hasSelectedMap && (
					<>
						<StudioSlider
							ariaLabel={t('mapOverlayOpacity')}
							title={t('mapOverlayOpacity')}
							value={inspectOverlayOpacity}
							defaultValue={1}
							min={0.1}
							max={1}
							step={0.05}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(v) => setInspectOverlayOpacity(v)}
							className="flex items-center gap-1 text-[10px]"
							trackClassName="w-14"
							readoutClassName="font-mono-num text-ink-muted w-8 text-right"
						/>
						<button
							type="button"
							aria-pressed={showAlignBar || Boolean(dimInfo?.ratioMismatch)}
							onClick={() => setShowAlignBar(!showAlignBar)}
							className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] ${
								dimInfo?.ratioMismatch
									? 'bg-amber-soft text-amber font-medium'
									: showAlignBar || xformModified
										? 'bg-accent-soft text-accent font-medium'
										: 'bg-surface hover:bg-hover text-ink-muted'
							}`}
						>
							{dimInfo?.ratioMismatch && (
								<span className="bg-amber inline-block h-1.5 w-1.5 rounded-full" />
							)}
							<span>{t('alignMap')}</span>
						</button>
					</>
				)}

				{canRegenerateChannel && hasSelectedMap && (
					<button
						type="button"
						disabled={hasBusyJob}
						title={`${t('regenerateMap')} (~${mapRegenCost})`}
						onClick={handleRegenerateChannel}
						className="bg-surface hover:bg-hover border-border-subtle text-ink-muted hover:text-ink flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] disabled:opacity-40"
					>
						<RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
						<span>{tr('Rerun')}</span>
					</button>
				)}

				<button
					type="button"
					aria-pressed={inspectSoloSelected}
					onClick={() => setInspectSoloSelected(!inspectSoloSelected)}
					className={`rounded px-1.5 py-0.5 text-[10px] ${
						inspectSoloSelected
							? 'bg-accent-soft text-accent'
							: 'bg-surface hover:bg-hover text-ink-muted'
					}`}
				>
					{inspectSoloSelected ? t('inspectSolo') : t('inspectAllLayers')}
				</button>

				{viewChannel === 'depth' && (
					<button
						type="button"
						aria-pressed={depthColormap === 'relief'}
						onClick={() => setDepthColormap(depthColormap === 'relief' ? 'grayscale' : 'relief')}
						className="bg-surface hover:bg-hover border-border-subtle rounded border px-1.5 py-0.5 text-[10px]"
					>
						{depthColormap === 'relief' ? t('depthColor') : t('depthGray')}
					</button>
				)}

				{viewChannel === 'normals' && (
					<>
						<button
							type="button"
							aria-pressed={normalDiagOverlay}
							title={t('normalDiagTitle')}
							onClick={() => setNormalDiagOverlay(!normalDiagOverlay)}
							className={`rounded px-1.5 py-0.5 text-[10px] ${
								normalDiagOverlay
									? 'bg-amber-soft text-amber font-medium'
									: 'bg-surface hover:bg-hover text-ink-muted'
							}`}
						>
							{t('normalDiag')}
						</button>
						<button
							type="button"
							aria-pressed={Boolean(activeDoc.relight.flipNormalX)}
							onClick={() => updateRelight({ flipNormalX: !activeDoc.relight.flipNormalX }, true)}
							className={`rounded px-1.5 py-0.5 text-[10px] ${
								activeDoc.relight.flipNormalX
									? 'bg-accent-soft text-accent'
									: 'bg-surface hover:bg-hover text-ink-muted'
							}`}
						>
							{tr('Flip X')}
						</button>
						<button
							type="button"
							aria-pressed={Boolean(activeDoc.relight.flipNormalY)}
							onClick={() => updateRelight({ flipNormalY: !activeDoc.relight.flipNormalY }, true)}
							className={`rounded px-1.5 py-0.5 text-[10px] ${
								activeDoc.relight.flipNormalY
									? 'bg-accent-soft text-accent'
									: 'bg-surface hover:bg-hover text-ink-muted'
							}`}
						>
							{tr('Flip Y')}
						</button>
					</>
				)}

				<button
					type="button"
					onClick={() => setViewChannel('composite')}
					className="bg-elevated hover:bg-hover border-border-strong ml-0.5 flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium"
				>
					<X className="h-3 w-3" aria-hidden="true" />
					<span>{t('backToComposite')}</span>
				</button>
			</div>

			{alignRowOpen && selectedLayer && (
				<div className="border-border-subtle flex w-full flex-wrap items-center gap-2 border-t pt-1.5 text-[10px]">
					{dimInfo && (
						<span
							className={`font-mono-num ${
								dimInfo.ratioMismatch ? 'text-amber font-medium' : 'text-ink-muted'
							}`}
						>
							{dimInfo.ratioMismatch
								? `${t('mapRatioMismatch')}: ${dimInfo.mapW}×${dimInfo.mapH} ≠ ${dimInfo.srcW}×${dimInfo.srcH}`
								: `${dimInfo.mapW}×${dimInfo.mapH}`}
						</span>
					)}
					<button
						type="button"
						disabled={aligning || !selectedLayer.srcDataUrl}
						onClick={() => {
							setAligning(true)
							void autoAlignLayerPerception(
								selectedLayer.id,
								viewChannel as 'normals' | 'depth' | 'segmentation'
							).finally(() => setAligning(false))
						}}
						className="bg-accent text-on-accent rounded px-2 py-0.5 font-medium disabled:opacity-50"
					>
						{aligning ? '...' : t('autoAlign')}
					</button>
					{dimInfo && (
						<>
							<button
								type="button"
								onClick={() =>
									updatePerceptionTransform(
										selectedLayer.id,
										viewChannel as 'normals' | 'depth' | 'segmentation',
										computeAspectFitTransform(
											dimInfo.srcW,
											dimInfo.srcH,
											dimInfo.mapW,
											dimInfo.mapH,
											'contain'
										),
										true
									)
								}
								className="bg-surface hover:bg-hover border-border-subtle rounded border px-1.5 py-0.5"
							>
								{t('fitContain')}
							</button>
							<button
								type="button"
								onClick={() =>
									updatePerceptionTransform(
										selectedLayer.id,
										viewChannel as 'normals' | 'depth' | 'segmentation',
										computeAspectFitTransform(
											dimInfo.srcW,
											dimInfo.srcH,
											dimInfo.mapW,
											dimInfo.mapH,
											'cover'
										),
										true
									)
								}
								className="bg-surface hover:bg-hover border-border-subtle rounded border px-1.5 py-0.5"
							>
								{t('fitCover')}
							</button>
						</>
					)}
					<button
						type="button"
						onClick={() =>
							updatePerceptionTransform(
								selectedLayer.id,
								viewChannel as 'normals' | 'depth' | 'segmentation',
								undefined,
								true
							)
						}
						className="bg-surface hover:bg-hover border-border-subtle rounded border px-1.5 py-0.5"
					>
						{t('resetAlign')}
					</button>

					<StudioSlider
						label="X"
						ariaLabel={t('alignOffsetX')}
						value={curXform.offsetX}
						defaultValue={0}
						min={-0.25}
						max={0.25}
						step={0.002}
						displayScale={100}
						decimals={1}
						unit="%"
						onChange={(v) =>
							updatePerceptionTransform(
								selectedLayer.id,
								viewChannel as 'normals' | 'depth' | 'segmentation',
								{ ...curXform, offsetX: v }
							)
						}
						onCommit={() => commitHistory('Align perception map', 'layer')}
						className="flex items-center gap-1 text-[10px]"
						labelClassName="text-ink-muted shrink-0"
						trackClassName="w-16"
						readoutClassName="font-mono-num w-10 text-right"
					/>
					<StudioSlider
						label="Y"
						ariaLabel={t('alignOffsetY')}
						value={curXform.offsetY}
						defaultValue={0}
						min={-0.25}
						max={0.25}
						step={0.002}
						displayScale={100}
						decimals={1}
						unit="%"
						onChange={(v) =>
							updatePerceptionTransform(
								selectedLayer.id,
								viewChannel as 'normals' | 'depth' | 'segmentation',
								{ ...curXform, offsetY: v }
							)
						}
						onCommit={() => commitHistory('Align perception map', 'layer')}
						className="flex items-center gap-1 text-[10px]"
						labelClassName="text-ink-muted shrink-0"
						trackClassName="w-16"
						readoutClassName="font-mono-num w-10 text-right"
					/>
					<StudioSlider
						label="W"
						ariaLabel={t('alignScaleX')}
						value={curXform.scaleX}
						defaultValue={1}
						min={0.5}
						max={1.8}
						step={0.005}
						displayScale={100}
						decimals={0}
						unit="%"
						onChange={(v) =>
							updatePerceptionTransform(
								selectedLayer.id,
								viewChannel as 'normals' | 'depth' | 'segmentation',
								{ ...curXform, scaleX: v }
							)
						}
						onCommit={() => commitHistory('Align perception map', 'layer')}
						className="flex items-center gap-1 text-[10px]"
						labelClassName="text-ink-muted shrink-0"
						trackClassName="w-16"
						readoutClassName="font-mono-num w-9 text-right"
					/>
					<StudioSlider
						label="H"
						ariaLabel={t('alignScaleY')}
						value={curXform.scaleY}
						defaultValue={1}
						min={0.5}
						max={1.8}
						step={0.005}
						displayScale={100}
						decimals={0}
						unit="%"
						onChange={(v) =>
							updatePerceptionTransform(
								selectedLayer.id,
								viewChannel as 'normals' | 'depth' | 'segmentation',
								{ ...curXform, scaleY: v }
							)
						}
						onCommit={() => commitHistory('Align perception map', 'layer')}
						className="flex items-center gap-1 text-[10px]"
						labelClassName="text-ink-muted shrink-0"
						trackClassName="w-16"
						readoutClassName="font-mono-num w-9 text-right"
					/>
				</div>
			)}

			{viewChannel === 'normals' && normalDiagOverlay && (
				<div className="border-border-subtle text-ink-muted flex w-full items-center gap-2 border-t pt-1 text-[10px]">
					<span className="inline-block h-2 w-2 rounded-full bg-[#f59e0b]" />
					<span className="inline-block h-2 w-2 rounded-full bg-[#ef4444]" />
					<span>{t('normalDiagLegend')}</span>
				</div>
			)}

			{viewChannel === 'segmentation' && selectedLayer?.perception.segmentationDataUrl && (
				<div className="border-border-subtle flex w-full flex-wrap items-center gap-1 border-t pt-1.5 text-[10px]">
					{(
						[
							['opacity-mask', t('segPickOpacity')],
							['ai-mask', t('segPickAiMask')],
							['extract-layer', t('segPickExtract')]
						] as const
					).map(([mode, label]) => (
						<button
							key={mode}
							type="button"
							aria-pressed={segPickAction === mode}
							onClick={() => setSegPickAction(segPickAction === mode ? null : mode)}
							className={`ds-btn h-5 px-1.5 text-[10px] ${
								segPickAction === mode ? 'ds-btn-primary' : 'ds-btn-secondary'
							}`}
						>
							{label}
						</button>
					))}
					{segPickAction && (
						<span className="text-accent-ink ml-1 text-[10px] font-medium">{t('segPickHint')}</span>
					)}
				</div>
			)}
		</div>
	)
}
