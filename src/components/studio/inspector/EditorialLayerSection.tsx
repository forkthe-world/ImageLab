// Editorial Layer Props Section: Story Frame, Picture Frame & Text Wrap (M2)
// --------------------------------------------------------------------------
// Description: Compact, progressive-disclosure inspector controls mounted inside Props for
// Threaded Story Frames, Non-Destructive Picture Frames (with 1-click Place Image & Fit modes),
// and Live Text Wrap (None / Bounding Box / Object Shape / Alpha Silhouette / Jump Object).

import {
	ChevronDown,
	ChevronRight,
	Edit3,
	Frame,
	ImagePlus,
	Link2,
	Plus,
	Table2,
	Unlink2
} from 'lucide-react'
import { useRef, useState } from 'react'
import {
	addTableCol,
	addTableRow,
	applyTableTheme,
	EDITORIAL_TABLE_THEMES,
	layoutEditorialStory,
	type PictureFrameShape,
	type TextWrapMode
} from '../../../lib/editorial'
import { fileToDataUrl, measureImageDataUrl } from '../../../lib/localFiles'
import type { Layer, StudioDocument } from '../../../lib/types'
import { useStudioStore } from '../../../store/studioStore'
import { useTr } from '../../../lib/i18n'

const WRAP_MODES: ReadonlyArray<{ id: TextWrapMode; label: string }> = [
	{ id: 'none', label: 'None' },
	{ id: 'bounding-box', label: 'Box' },
	{ id: 'object-shape', label: 'Shape' },
	{ id: 'alpha-silhouette', label: 'Alpha' },
	{ id: 'jump-object', label: 'Jump' }
]

const FRAME_SHAPES: ReadonlyArray<{ id: PictureFrameShape; label: string }> = [
	{ id: 'rect', label: 'Rect' },
	{ id: 'rounded-rect', label: 'Round' },
	{ id: 'ellipse', label: 'Ellipse' },
	{ id: 'polygon', label: 'Poly' }
]

export function EditorialLayerSection({ doc, layer }: { doc: StudioDocument; layer: Layer }) {
	const tr = useTr()
	const setEditingStoryState = useStudioStore((s) => s.setEditingStoryState)
	const setThreadingStoryState = useStudioStore((s) => s.setThreadingStoryState)
	const createStoryFrame = useStudioStore((s) => s.createStoryFrame)
	const unthreadStoryFrame = useStudioStore((s) => s.unthreadStoryFrame)
	const updateStoryFrameSpec = useStudioStore((s) => s.updateStoryFrameSpec)
	const updateLayerTextWrap = useStudioStore((s) => s.updateLayerTextWrap)
	const toggleLayerPictureFrame = useStudioStore((s) => s.toggleLayerPictureFrame)
	const updatePictureFrameSpec = useStudioStore((s) => s.updatePictureFrameSpec)
	const fitPictureFrameContent = useStudioStore((s) => s.fitPictureFrameContent)
	const setEditingPictureFrameLayerId = useStudioStore((s) => s.setEditingPictureFrameLayerId)
	const editingPictureFrameLayerId = useStudioStore((s) => s.editingPictureFrameLayerId)
	const setTableEditorPanelOpen = useStudioStore((s) => s.setTableEditorPanelOpen)
	const updateEditorialTableSpec = useStudioStore((s) => s.updateEditorialTableSpec)
	const updateLayer = useStudioStore((s) => s.updateLayer)
	const showToast = useStudioStore((s) => s.showToast)

	const fileInputRef = useRef<HTMLInputElement>(null)
	const [wrapOpen, setWrapOpen] = useState(
		Boolean(layer.textWrap && layer.textWrap.mode !== 'none')
	)
	const [frameOpen, setFrameOpen] = useState(Boolean(layer.frameSpec))

	const story = layer.storyFrame
		? (doc.stories?.find((st) => st.id === layer.storyFrame!.storyId) ?? null)
		: null
	const storyLayout = story ? layoutEditorialStory(doc, story) : null
	const frameLayout = storyLayout?.framesById.get(layer.id) ?? null
	const threadIndex = story ? story.frameLayerIds.indexOf(layer.id) : -1
	const threadCount = story ? story.frameLayerIds.length : 0

	const wrap = layer.textWrap
	const wrapMode: TextWrapMode = wrap?.mode ?? 'none'
	const canHavePictureFrame = layer.kind === 'raster' || Boolean(layer.frameSpec)

	const handlePlaceImageFile = async (file: File | undefined) => {
		if (!file) return
		try {
			const dataUrl = await fileToDataUrl(file)
			await measureImageDataUrl(dataUrl)
			updateLayer(
				layer.id,
				{
					srcDataUrl: dataUrl,
					frameSpec: {
						...(layer.frameSpec ?? {
							shape: 'rect',
							contentOffsetX: 0,
							contentOffsetY: 0,
							contentScaleX: 1,
							contentScaleY: 1,
							contentRotation: 0,
							fitMode: 'fill-proportional'
						}),
						emptyPlaceholder: false,
						fitMode: 'fill-proportional'
					}
				},
				true,
				'Place Image in Frame'
			)
			showToast(`Placed ${file.name} in frame`, 'success')
		} catch (err) {
			showToast(err instanceof Error ? err.message : 'Failed to place image', 'error')
		}
	}

	return (
		<div className="space-y-1.5 text-[11px]">
			{/* 0. Native Editorial Table Controls (M3) */}
			{layer.tableSpec && (
				<div className="border-border-subtle space-y-2 border-t pt-2 first:border-t-0 first:pt-0">
					<div className="flex items-center justify-between gap-1">
						<span className="text-ink-muted flex items-center gap-1 text-[10px] font-semibold tracking-wide uppercase">
							<Table2 className="h-3 w-3" aria-hidden="true" />
							<span>
								{tr('Editorial Table (')}
								{layer.tableSpec.rows}×{layer.tableSpec.cols})
							</span>
						</span>
						<button
							type="button"
							onClick={() => setTableEditorPanelOpen(true)}
							className="ds-btn ds-btn-secondary h-5.5 gap-1 px-2 text-[9.5px]"
						>
							<Edit3 className="h-2.5 w-2.5" aria-hidden="true" />
							<span>{tr('Edit…')}</span>
						</button>
					</div>

					<div
						className="ds-segmented grid w-full grid-cols-4"
						role="group"
						aria-label={tr('Table style')}
					>
						{EDITORIAL_TABLE_THEMES.map((th) => (
							<button
								key={th.id}
								type="button"
								aria-pressed={layer.tableSpec!.themeId === th.id}
								onClick={() =>
									updateEditorialTableSpec(layer.id, applyTableTheme(layer.tableSpec!, th.id), true)
								}
								className="ds-segmented-btn h-5 truncate px-1 text-[9px]"
							>
								{th.shortLabel}
							</button>
						))}
					</div>

					<div className="flex items-center gap-1">
						<button
							type="button"
							onClick={() =>
								updateEditorialTableSpec(
									layer.id,
									addTableRow(layer.tableSpec!, layer.tableSpec!.rows),
									true
								)
							}
							className="ds-btn ds-btn-secondary h-5.5 flex-1 justify-center gap-0.5 text-[9.5px]"
						>
							<Plus className="h-2.5 w-2.5" aria-hidden="true" />
							<span>{tr('Row')}</span>
						</button>
						<button
							type="button"
							onClick={() =>
								updateEditorialTableSpec(
									layer.id,
									addTableCol(layer.tableSpec!, layer.tableSpec!.cols),
									true
								)
							}
							className="ds-btn ds-btn-secondary h-5.5 flex-1 justify-center gap-0.5 text-[9.5px]"
						>
							<Plus className="h-2.5 w-2.5" aria-hidden="true" />
							<span>{tr('Col')}</span>
						</button>
					</div>
				</div>
			)}

			{/* 1. Threaded Story Frame Controls */}
			{layer.storyFrame && story && (
				<div className="border-border-subtle space-y-2 border-t pt-2 first:border-t-0 first:pt-0">
					<div className="flex items-center justify-between gap-1">
						<span className="text-ink-muted text-[10px] font-semibold tracking-wide uppercase">
							{tr('Story Frame')} {threadCount > 1 ? `(${threadIndex + 1}/${threadCount})` : ''}
						</span>
						{frameLayout?.overset && (
							<span className="bg-danger/15 text-danger rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold">
								{tr('Overset +')}
							</span>
						)}
					</div>

					<div className="flex flex-wrap items-center gap-1">
						<button
							type="button"
							onClick={() =>
								setEditingStoryState({
									storyId: story.id,
									frameLayerId: layer.id,
									caretOffset: frameLayout?.endOffset ?? 0,
									anchorOffset: frameLayout?.endOffset ?? 0
								})
							}
							className="ds-btn ds-btn-secondary h-6 gap-1 px-1.5 text-[10px]"
						>
							<Edit3 className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Edit')}</span>
						</button>
						<button
							type="button"
							onClick={() => setThreadingStoryState({ sourceLayerId: layer.id, storyId: story.id })}
							title={tr('Click another frame or drag a new frame to link thread')}
							className="ds-btn ds-btn-secondary h-6 gap-1 px-1.5 text-[10px]"
						>
							<Link2 className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Thread')}</span>
						</button>
						<button
							type="button"
							onClick={() =>
								createStoryFrame({
									x: layer.x + layer.width + 64,
									y: layer.y,
									width: layer.width,
									height: layer.height,
									columns: layer.storyFrame!.columns,
									threadFromLayerId: layer.id
								})
							}
							title={tr('Spawn a linked continuation frame beside this one')}
							className="ds-btn ds-btn-secondary h-6 gap-0.5 px-1.5 text-[10px]"
						>
							<Plus className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Next')}</span>
						</button>
						{threadCount > 1 && (
							<button
								type="button"
								onClick={() => unthreadStoryFrame(layer.id)}
								title={tr('Detach this frame from story thread')}
								className="ds-btn ds-btn-secondary h-6 px-1.5 text-[10px]"
							>
								<Unlink2 className="h-3 w-3" aria-hidden="true" />
							</button>
						)}
					</div>

					<div className="grid grid-cols-3 gap-1">
						<label className="space-y-0.5">
							<span className="text-ink-faint block text-[9px]">{tr('Cols')}</span>
							<input
								type="number"
								min={1}
								max={6}
								value={layer.storyFrame.columns}
								onChange={(e) =>
									updateStoryFrameSpec(
										layer.id,
										{ columns: Math.max(1, Math.min(6, Math.round(Number(e.target.value) || 1))) },
										true
									)
								}
								className="bg-surface border-border-subtle font-mono-num h-5 w-full rounded border px-1 text-[10px]"
							/>
						</label>
						<label className="space-y-0.5">
							<span className="text-ink-faint block text-[9px]">{tr('Gutter px')}</span>
							<input
								type="number"
								min={0}
								max={120}
								value={layer.storyFrame.gutterPx}
								onChange={(e) =>
									updateStoryFrameSpec(
										layer.id,
										{
											gutterPx: Math.max(0, Math.min(120, Math.round(Number(e.target.value) || 0)))
										},
										true
									)
								}
								className="bg-surface border-border-subtle font-mono-num h-5 w-full rounded border px-1 text-[10px]"
							/>
						</label>
						<label className="space-y-0.5">
							<span className="text-ink-faint block text-[9px]">{tr('Inset px')}</span>
							<input
								type="number"
								min={0}
								max={120}
								value={layer.storyFrame.insetLeftPx}
								onChange={(e) => {
									const v = Math.max(0, Math.min(120, Math.round(Number(e.target.value) || 0)))
									updateStoryFrameSpec(
										layer.id,
										{ insetTopPx: v, insetRightPx: v, insetBottomPx: v, insetLeftPx: v },
										true
									)
								}}
								className="bg-surface border-border-subtle font-mono-num h-5 w-full rounded border px-1 text-[10px]"
							/>
						</label>
					</div>

					<div className="flex items-center justify-between gap-1">
						<div className="ds-segmented" role="group" aria-label={tr('Vertical alignment')}>
							{(['top', 'middle', 'bottom'] as const).map((va) => (
								<button
									key={va}
									type="button"
									aria-pressed={layer.storyFrame!.verticalAlign === va}
									onClick={() => updateStoryFrameSpec(layer.id, { verticalAlign: va }, true)}
									className="ds-segmented-btn h-5 px-1.5 text-[9.5px] capitalize"
								>
									{va}
								</button>
							))}
						</div>
						<label className="text-ink-muted flex cursor-pointer items-center gap-1 text-[9.5px]">
							<input
								type="checkbox"
								checked={Boolean(layer.storyFrame.ignoreTextWrap)}
								onChange={(e) =>
									updateStoryFrameSpec(layer.id, { ignoreTextWrap: e.target.checked }, true)
								}
								className="accent-accent h-3 w-3"
							/>
							<span>{tr('Ignore Wrap')}</span>
						</label>
					</div>
				</div>
			)}

			{/* 2. Non-Destructive Picture Frame Controls */}
			{canHavePictureFrame && (
				<div className="border-border-subtle space-y-1.5 border-t pt-2">
					<div className="flex items-center justify-between gap-1">
						<button
							type="button"
							aria-expanded={frameOpen || Boolean(layer.frameSpec)}
							onClick={() => setFrameOpen((v) => !v)}
							className="text-ink-muted hover:text-ink flex items-center gap-1 text-[10px] font-semibold tracking-wide uppercase"
						>
							{frameOpen || layer.frameSpec ? (
								<ChevronDown className="h-3 w-3 opacity-70" aria-hidden="true" />
							) : (
								<ChevronRight className="h-3 w-3 opacity-70" aria-hidden="true" />
							)}
							<span>{tr('Picture Frame')}</span>
						</button>
						<button
							type="button"
							aria-pressed={Boolean(layer.frameSpec)}
							onClick={() => {
								toggleLayerPictureFrame(layer.id)
								setFrameOpen(true)
							}}
							className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] ${
								layer.frameSpec
									? 'bg-accent-soft text-accent border-transparent font-medium'
									: 'border-border-subtle text-ink-muted hover:bg-hover'
							}`}
						>
							<Frame className="h-2.5 w-2.5" aria-hidden="true" />
							<span>{layer.frameSpec ? tr('Active') : tr('Enable')}</span>
						</button>
					</div>

					{layer.frameSpec && (
						<div className="space-y-1.5 pt-0.5">
							<input
								ref={fileInputRef}
								type="file"
								accept="image/*"
								className="hidden"
								onChange={(e) => {
									void handlePlaceImageFile(e.target.files?.[0])
									e.target.value = ''
								}}
							/>
							<div className="flex items-center gap-1">
								<button
									type="button"
									onClick={() => fileInputRef.current?.click()}
									className="ds-btn ds-btn-secondary h-6 flex-1 justify-center gap-1 px-1.5 text-[10px]"
								>
									<ImagePlus className="h-3 w-3" aria-hidden="true" />
									<span>
										{layer.srcDataUrl && !layer.frameSpec.emptyPlaceholder
											? tr('Replace')
											: tr('Place Image…')}
									</span>
								</button>
								{layer.srcDataUrl && !layer.frameSpec.emptyPlaceholder && (
									<button
										type="button"
										aria-pressed={editingPictureFrameLayerId === layer.id}
										onClick={() =>
											setEditingPictureFrameLayerId(
												editingPictureFrameLayerId === layer.id ? null : layer.id
											)
										}
										className={`h-6 rounded border px-2 text-[10px] ${
											editingPictureFrameLayerId === layer.id
												? 'bg-accent-soft text-accent border-transparent font-medium'
												: 'border-border-subtle text-ink-muted hover:bg-hover'
										}`}
									>
										{tr('Pan Photo')}
									</button>
								)}
							</div>

							<div
								className="ds-segmented w-full"
								role="group"
								aria-label={tr('Picture frame shape')}
							>
								{FRAME_SHAPES.map((sh) => (
									<button
										key={sh.id}
										type="button"
										aria-pressed={layer.frameSpec!.shape === sh.id}
										onClick={() => updatePictureFrameSpec(layer.id, { shape: sh.id }, true)}
										className="ds-segmented-btn h-5 flex-1 px-1 text-[9.5px]"
									>
										{sh.label}
									</button>
								))}
							</div>

							{layer.frameSpec.shape === 'rounded-rect' && (
								<label className="flex items-center justify-between gap-2 text-[10px]">
									<span className="text-ink-faint">{tr('Radius px')}</span>
									<input
										type="number"
										min={0}
										max={400}
										value={layer.frameSpec.cornerRadius ?? 18}
										onChange={(e) =>
											updatePictureFrameSpec(
												layer.id,
												{ cornerRadius: Math.max(0, Number(e.target.value) || 0) },
												true
											)
										}
										className="bg-surface border-border-subtle font-mono-num h-5 w-16 rounded border px-1 text-[10px]"
									/>
								</label>
							)}

							{layer.frameSpec.shape === 'polygon' && (
								<label className="flex items-center justify-between gap-2 text-[10px]">
									<span className="text-ink-faint">{tr('Sides')}</span>
									<input
										type="number"
										min={3}
										max={24}
										value={layer.frameSpec.sides ?? 6}
										onChange={(e) =>
											updatePictureFrameSpec(
												layer.id,
												{
													sides: Math.max(3, Math.min(24, Math.round(Number(e.target.value) || 6)))
												},
												true
											)
										}
										className="bg-surface border-border-subtle font-mono-num h-5 w-16 rounded border px-1 text-[10px]"
									/>
								</label>
							)}

							<div className="flex flex-wrap gap-1">
								{(
									[
										['fill-proportional', 'Fill'],
										['fit-content', 'Fit'],
										['center', 'Center'],
										['fit-frame-to-content', 'Fit Frame'],
										['reset', 'Reset']
									] as const
								).map(([mode, label]) => (
									<button
										key={mode}
										type="button"
										onClick={() => fitPictureFrameContent(layer.id, mode)}
										className="border-border-subtle bg-panel hover:bg-hover rounded border px-1.5 py-0.5 text-[9.5px]"
									>
										{label}
									</button>
								))}
							</div>
						</div>
					)}
				</div>
			)}

			{/* 3. Text Wrap Obstacle Controls (for non-story layers: cutouts, photos, shapes, frames) */}
			{!layer.storyFrame && (
				<div className="border-border-subtle space-y-1.5 border-t pt-2">
					<button
						type="button"
						aria-expanded={wrapOpen || wrapMode !== 'none'}
						onClick={() => setWrapOpen((v) => !v)}
						className="text-ink-muted hover:text-ink flex w-full items-center justify-between text-[10px] font-semibold tracking-wide uppercase"
					>
						<span className="flex items-center gap-1">
							{wrapOpen || wrapMode !== 'none' ? (
								<ChevronDown className="h-3 w-3 opacity-70" aria-hidden="true" />
							) : (
								<ChevronRight className="h-3 w-3 opacity-70" aria-hidden="true" />
							)}
							<span>{tr('Text Wrap')}</span>
						</span>
						{wrapMode !== 'none' && (
							<span className="bg-accent-soft text-accent rounded px-1.5 py-0.5 font-mono text-[8.5px]">
								{wrapMode}
							</span>
						)}
					</button>

					{(wrapOpen || wrapMode !== 'none') && (
						<div className="space-y-1.5 pt-0.5">
							<div className="ds-segmented w-full" role="group" aria-label={tr('Text wrap mode')}>
								{WRAP_MODES.map((m) => (
									<button
										key={m.id}
										type="button"
										aria-pressed={wrapMode === m.id}
										onClick={() => updateLayerTextWrap(layer.id, { mode: m.id }, true)}
										className="ds-segmented-btn h-5 flex-1 px-1 text-[9.5px]"
									>
										{m.label}
									</button>
								))}
							</div>

							{wrapMode !== 'none' && (
								<>
									<div className="flex items-center justify-between gap-2 text-[10px]">
										<span className="text-ink-faint">{tr('Offset px')}</span>
										<input
											type="range"
											aria-label={tr('Text wrap offset')}
											min={0}
											max={96}
											step={2}
											value={wrap?.offsetLeftPx ?? 16}
											onChange={(e) => {
												const v = Number(e.target.value) || 0
												updateLayerTextWrap(
													layer.id,
													{ offsetTopPx: v, offsetBottomPx: v, offsetLeftPx: v, offsetRightPx: v },
													false
												)
											}}
											onPointerUp={(e) => {
												const v = Number((e.target as HTMLInputElement).value) || 0
												updateLayerTextWrap(
													layer.id,
													{ offsetTopPx: v, offsetBottomPx: v, offsetLeftPx: v, offsetRightPx: v },
													true
												)
											}}
											className="accent-accent h-1 flex-1 cursor-pointer"
										/>
										<span className="font-mono-num text-ink-muted w-7 text-right">
											{wrap?.offsetLeftPx ?? 16}
										</span>
									</div>

									{wrapMode === 'alpha-silhouette' && (
										<div className="flex items-center justify-between gap-2 text-[10px]">
											<span className="text-ink-faint">{tr('Alpha Thr')}</span>
											<input
												type="range"
												aria-label={tr('Alpha silhouette threshold')}
												min={4}
												max={220}
												step={4}
												value={wrap?.alphaThreshold ?? 24}
												onChange={(e) =>
													updateLayerTextWrap(
														layer.id,
														{ alphaThreshold: Number(e.target.value) || 24 },
														false
													)
												}
												onPointerUp={(e) =>
													updateLayerTextWrap(
														layer.id,
														{ alphaThreshold: Number((e.target as HTMLInputElement).value) || 24 },
														true
													)
												}
												className="accent-accent h-1 flex-1 cursor-pointer"
											/>
											<span className="font-mono-num text-ink-muted w-7 text-right">
												{wrap?.alphaThreshold ?? 24}
											</span>
										</div>
									)}
								</>
							)}
						</div>
					)}
				</div>
			)}
		</div>
	)
}
