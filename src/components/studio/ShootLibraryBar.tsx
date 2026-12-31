// Shoot Library Bar (Collapsible Filmstrip + Contact-Sheet Grid)
// -----------------------------------------------------------------
// Description: Capture One-style shoot folder browser with progressive thumbnails,
// 1-5 star ratings, Pick/Reject flags, Live Tether Watch, Session Look Sync, and
// non-destructive .ilb sidecars.

import {
	ArrowUpRight,
	Check,
	ChevronLeft,
	ChevronRight,
	ClipboardCopy,
	ClipboardPaste,
	FolderOpen,
	LayoutGrid,
	Radio,
	RefreshCw,
	Save,
	SlidersHorizontal,
	Star,
	X
} from 'lucide-react'
import { useEffect } from 'react'
import { useT, useTr } from '../../lib/i18n'
import {
	filterAndSortShootItems,
	isDirectoryPickerSupported,
	type ShootFilterFlag,
	type ShootItem,
	type ShootRating,
	type ShootSortBy
} from '../../lib/shootLibrary'
import { useShootStore } from '../../store/shootStore'
import { useStudioStore } from '../../store/studioStore'

function RatingStars({
	rating,
	onRate,
	compact = false
}: {
	rating: ShootRating
	onRate: (r: ShootRating) => void
	compact?: boolean
}) {
	return (
		<div
			className="flex items-center gap-0.5"
			onClick={(e) => e.stopPropagation()}
			onDoubleClick={(e) => e.stopPropagation()}
		>
			{([1, 2, 3, 4, 5] as const).map((star) => {
				const filled = star <= rating
				return (
					<button
						key={star}
						type="button"
						aria-label={`Rate ${star} stars`}
						onClick={() => onRate(rating === star ? 0 : star)}
						className={`rounded p-0.5 transition-colors ${
							filled ? 'text-accent' : 'text-ink-faint/55 hover:text-ink-muted'
						}`}
					>
						<Star
							className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'}
							fill={filled ? 'currentColor' : 'none'}
							aria-hidden="true"
						/>
					</button>
				)
			})}
		</div>
	)
}

function ShootToolbar({ isGrid }: { isGrid: boolean }) {
	const tr = useTr()
	const t = useT()
	const folderName = useShootStore((s) => s.folderName)
	const dirHandle = useShootStore((s) => s.dirHandle)
	const items = useShootStore((s) => s.items)
	const activeItemId = useShootStore((s) => s.activeItemId)
	const selectedItemIds = useShootStore((s) => s.selectedItemIds)
	const filter = useShootStore((s) => s.filter)
	const liveWatch = useShootStore((s) => s.liveWatch)
	const autoSelectNewest = useShootStore((s) => s.autoSelectNewest)
	const scanning = useShootStore((s) => s.scanning)
	const copiedLook = useShootStore((s) => s.copiedLook)

	const setFilter = useShootStore((s) => s.setFilter)
	const setLiveWatch = useShootStore((s) => s.setLiveWatch)
	const setAutoSelectNewest = useShootStore((s) => s.setAutoSelectNewest)
	const setViewMode = useShootStore((s) => s.setViewMode)
	const refreshFolder = useShootStore((s) => s.refreshFolder)
	const copyLookFromActiveDoc = useShootStore((s) => s.copyLookFromActiveDoc)
	const applyCopiedLookToItems = useShootStore((s) => s.applyCopiedLookToItems)
	const saveActiveSidecar = useShootStore((s) => s.saveActiveSidecar)
	const sendItemToCompose = useShootStore((s) => s.sendItemToCompose)
	const closeLibrary = useShootStore((s) => s.closeLibrary)

	const visible = filterAndSortShootItems(items, filter)
	const targetIds =
		selectedItemIds.length > 0 ? selectedItemIds : activeItemId ? [activeItemId] : []

	return (
		<div className="border-border-subtle bg-toolbar flex flex-wrap items-center justify-between gap-2 border-b px-2.5 py-1 text-[11px] select-none">
			<div className="flex flex-wrap items-center gap-2">
				<span className="flex items-center gap-1.5 font-semibold">
					<FolderOpen className="text-accent h-3.5 w-3.5" aria-hidden="true" />
					<span className="max-w-[140px] truncate">{folderName}</span>
					<span className="font-mono-num text-ink-muted font-normal">
						{visible.length}/{items.length}
					</span>
				</span>

				<input
					type="search"
					value={filter.query}
					onChange={(e) => setFilter({ query: e.target.value })}
					placeholder={tr('Filter shots…')}
					aria-label={tr('Filter shots')}
					className="bg-surface border-border-subtle h-6 w-28 rounded border px-1.5 text-[11px]"
				/>

				<div role="group" aria-label={tr('Flag filter')} className="ds-segmented">
					{(
						[
							['all', t('filterAll')],
							['pick', t('shootFilterPicks')],
							['reject', t('shootFilterRejected')]
						] as Array<[ShootFilterFlag, string]>
					).map(([id, label]) => (
						<button
							key={id}
							type="button"
							aria-pressed={filter.flag === id}
							onClick={() => setFilter({ flag: id })}
							className="ds-segmented-btn h-5 px-1.5 text-[10px]"
						>
							{label}
						</button>
					))}
				</div>

				<div className="flex items-center gap-0.5" title={tr('Minimum star rating')}>
					{([0, 1, 2, 3, 4, 5] as const).map((r) => (
						<button
							key={r}
							type="button"
							aria-pressed={filter.minRating === r}
							onClick={() => setFilter({ minRating: r })}
							className={`rounded px-1 py-0.5 text-[10px] ${
								filter.minRating === r
									? 'bg-accent-soft text-accent font-semibold'
									: 'text-ink-muted hover:bg-hover'
							}`}
						>
							{r === 0 ? tr('All★') : `${r}★+`}
						</button>
					))}
				</div>

				<select
					aria-label={tr('Sort shots')}
					value={filter.sortBy}
					onChange={(e) => setFilter({ sortBy: e.target.value as ShootSortBy })}
					className="bg-surface border-border-subtle h-6 rounded border px-1.5 text-[10.5px]"
				>
					<option value="name">{t('shootSortName')}</option>
					<option value="date-desc">{t('shootSortNewest')}</option>
					<option value="date-asc">{t('shootSortOldest')}</option>
					<option value="rating">{t('shootSortRating')}</option>
				</select>
			</div>

			<div className="flex flex-wrap items-center gap-1.5">
				{dirHandle && (
					<>
						<button
							type="button"
							aria-pressed={liveWatch}
							onClick={() => setLiveWatch(!liveWatch)}
							className={`ds-btn h-6 gap-1 px-2 text-[10.5px] ${
								liveWatch ? 'ds-btn-primary' : 'ds-btn-secondary'
							}`}
							title={tr('Watch folder every 2s for newly saved shots')}
						>
							<Radio className={`h-3 w-3 ${liveWatch ? 'animate-pulse' : ''}`} aria-hidden="true" />
							<span>{t('shootLiveWatch')}</span>
						</button>
						{liveWatch && (
							<label className="text-ink-muted flex cursor-pointer items-center gap-1 text-[10.5px]">
								<input
									type="checkbox"
									checked={autoSelectNewest}
									onChange={(e) => setAutoSelectNewest(e.target.checked)}
								/>
								<span>{t('shootAutoJump')}</span>
							</label>
						)}
						<button
							type="button"
							disabled={scanning}
							onClick={() => void refreshFolder(false)}
							title={tr('Rescan folder')}
							aria-label={tr('Rescan folder')}
							className="ds-btn ds-btn-secondary h-6 w-6 justify-center p-0 disabled:opacity-40"
						>
							<RefreshCw
								className={`h-3 w-3 ${scanning ? 'animate-spin' : ''}`}
								aria-hidden="true"
							/>
						</button>
					</>
				)}

				<span className="bg-border-subtle h-4 w-px" aria-hidden="true" />

				<button
					type="button"
					onClick={copyLookFromActiveDoc}
					className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[10.5px]"
					title={tr('Copy Darkroom grading & Relight 3D from active frame')}
				>
					<ClipboardCopy className="h-3 w-3" aria-hidden="true" />
					<span>{t('shootCopyLook')}</span>
				</button>
				<button
					type="button"
					disabled={!copiedLook || targetIds.length === 0}
					onClick={() => void applyCopiedLookToItems(targetIds)}
					className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[10.5px] disabled:opacity-40"
					title={tr('Apply copied look to selected shot(s)')}
				>
					<ClipboardPaste className="h-3 w-3" aria-hidden="true" />
					<span>
						{t('shootApplyLook')}
						{targetIds.length > 1 ? ` (${targetIds.length})` : ''}
					</span>
				</button>
				{dirHandle && activeItemId && (
					<button
						type="button"
						onClick={() => void saveActiveSidecar()}
						className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[10.5px]"
						title={tr('Save non-destructive .ilb sidecar into shoot folder')}
					>
						<Save className="h-3 w-3" aria-hidden="true" />
						<span>{t('shootSaveSidecar')}</span>
					</button>
				)}

				{targetIds.length > 0 && (
					<button
						type="button"
						onClick={() => void sendItemToCompose(targetIds[0])}
						className="ds-btn ds-btn-primary h-6 gap-1 px-2 text-[10.5px]"
						title={t('shootSendToCompose')}
					>
						<ArrowUpRight className="h-3 w-3" aria-hidden="true" />
						<span>{t('shootSendToCompose')}</span>
					</button>
				)}

				<span className="bg-border-subtle h-4 w-px" aria-hidden="true" />

				<button
					type="button"
					onClick={() => setViewMode(isGrid ? 'strip' : 'grid')}
					className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[10.5px]"
				>
					{isGrid ? (
						<>
							<SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
							<span>{t('shootFilmstrip')}</span>
						</>
					) : (
						<>
							<LayoutGrid className="h-3 w-3" aria-hidden="true" />
							<span>{t('shootContactSheet')}</span>
						</>
					)}
				</button>

				<button
					type="button"
					onClick={() => setViewMode('closed')}
					className="ds-btn ds-btn-ghost h-6 px-1.5 text-[10.5px]"
					title={tr('Collapse shoot library')}
				>
					{tr('Hide')}
				</button>
				<button
					type="button"
					aria-label={t('shootClose')}
					title={t('shootClose')}
					onClick={closeLibrary}
					className="hover:bg-hover text-ink-muted rounded p-1"
				>
					<X className="h-3.5 w-3.5" aria-hidden="true" />
				</button>
			</div>
		</div>
	)
}

function ShootFlagBadge({
	item,
	onTogglePick,
	onToggleReject
}: {
	item: ShootItem
	onTogglePick: () => void
	onToggleReject: () => void
}) {
	const tr = useTr()
	return (
		<div
			className="flex items-center gap-0.5"
			onClick={(e) => e.stopPropagation()}
			onDoubleClick={(e) => e.stopPropagation()}
		>
			<button
				type="button"
				title={tr('Pick (P)')}
				aria-label={tr('Pick')}
				aria-pressed={item.flag === 'pick'}
				onClick={onTogglePick}
				className={`flex h-4 w-4 items-center justify-center rounded border text-[9px] ${
					item.flag === 'pick'
						? 'border-emerald bg-emerald text-on-accent'
						: 'border-border-strong bg-surface/85 text-ink-muted hover:text-ink'
				}`}
			>
				<Check className="h-2.5 w-2.5" aria-hidden="true" />
			</button>
			<button
				type="button"
				title={tr('Reject (X)')}
				aria-label={tr('Reject')}
				aria-pressed={item.flag === 'reject'}
				onClick={onToggleReject}
				className={`flex h-4 w-4 items-center justify-center rounded border text-[9px] ${
					item.flag === 'reject'
						? 'border-danger bg-danger text-on-accent'
						: 'border-border-strong bg-surface/85 text-ink-muted hover:text-ink'
				}`}
			>
				<X className="h-2.5 w-2.5" aria-hidden="true" />
			</button>
		</div>
	)
}

export function ShootContactSheet({ forceVisible = false }: { forceVisible?: boolean } = {}) {
	const tr = useTr()
	const t = useT()
	const folderName = useShootStore((s) => s.folderName)
	const viewMode = useShootStore((s) => s.viewMode)
	const items = useShootStore((s) => s.items)
	const filter = useShootStore((s) => s.filter)
	const activeItemId = useShootStore((s) => s.activeItemId)
	const selectedItemIds = useShootStore((s) => s.selectedItemIds)

	const selectItem = useShootStore((s) => s.selectItem)
	const openShootItem = useShootStore((s) => s.openShootItem)
	const openFolderWithPicker = useShootStore((s) => s.openFolderWithPicker)
	const setViewMode = useShootStore((s) => s.setViewMode)
	const setItemRating = useShootStore((s) => s.setItemRating)
	const setItemFlag = useShootStore((s) => s.setItemFlag)

	const documents = useStudioStore((s) => s.documents)
	const activeDocId = useStudioStore((s) => s.activeDocId)
	const switchDocument = useStudioStore((s) => s.switchDocument)
	const setShootStageMode = useStudioStore((s) => s.setShootStageMode)

	if (!forceVisible && (!folderName || viewMode !== 'grid')) return null

	if (!folderName) {
		return (
			<div className="bg-well absolute inset-0 z-30 flex flex-col overflow-hidden p-4 select-none">
				<div className="border-border-subtle mb-3 flex items-center justify-between border-b pb-2 text-xs">
					<span className="font-semibold">
						{tr('Open Studio Shots (')}
						{documents.length})
					</span>
					<div className="flex items-center gap-2">
						{isDirectoryPickerSupported() && (
							<button
								type="button"
								onClick={() => void openFolderWithPicker()}
								className="ds-btn ds-btn-primary h-7 px-3 text-[11px]"
							>
								<FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
								<span>{tr('Open Shoot Folder…')}</span>
							</button>
						)}
						<button
							type="button"
							onClick={() => setShootStageMode('loupe')}
							className="ds-btn ds-btn-secondary h-7 px-2.5 text-[11px]"
						>
							{tr('Loupe View')}
						</button>
					</div>
				</div>
				<div className="grid grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-3 md:grid-cols-4">
					{documents.map((doc) => {
						const topRaster = [...doc.layers].reverse().find((l) => l.srcDataUrl)
						const isAct = doc.id === activeDocId
						return (
							<button
								key={doc.id}
								type="button"
								onClick={() => {
									switchDocument(doc.id)
									setShootStageMode('loupe')
								}}
								className={`bg-surface flex flex-col overflow-hidden rounded border text-left transition-colors ${
									isAct
										? 'border-border-strong ring-border-strong ring-1'
										: 'border-border-subtle hover:border-border-strong'
								}`}
							>
								<div className="checker-bg flex aspect-[4/3] w-full items-center justify-center overflow-hidden p-2">
									{topRaster?.srcDataUrl ? (
										<img
											src={topRaster.srcDataUrl}
											alt={doc.name}
											className="max-h-full max-w-full object-contain"
										/>
									) : (
										<span className="text-ink-faint text-[11px]">{tr('Blank Canvas')}</span>
									)}
								</div>
								<div className="border-border-subtle flex w-full items-center justify-between border-t px-2 py-1.5 text-[11px]">
									<span className="truncate font-medium">{doc.name}</span>
									<span className="font-mono-num text-ink-faint text-[10px]">
										{doc.width}×{doc.height}
									</span>
								</div>
							</button>
						)
					})}
				</div>
			</div>
		)
	}

	const visible = filterAndSortShootItems(items, filter)
	const selectedSet = new Set(selectedItemIds)

	return (
		<div className="bg-well absolute inset-0 z-30 flex flex-col overflow-hidden">
			<ShootToolbar isGrid />
			<div className="flex-1 overflow-y-auto p-3">
				{visible.length === 0 ? (
					<div className="text-ink-muted flex h-full items-center justify-center text-xs">
						{t('shootEmptyFilter')}
					</div>
				) : (
					<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
						{visible.map((item) => {
							const isActive = item.id === activeItemId
							const isSelected = selectedSet.has(item.id)
							return (
								<div
									key={item.id}
									onClick={(e) =>
										selectItem(item.id, {
											toggle: e.ctrlKey || e.metaKey,
											range: e.shiftKey
										})
									}
									onDoubleClick={() => {
										void openShootItem(item.id)
										setViewMode('strip')
										setShootStageMode('loupe')
									}}
									className={`bg-surface group relative flex cursor-pointer flex-col overflow-hidden rounded border transition-colors ${
										isActive
											? 'border-border-strong ring-border-strong ring-1'
											: isSelected
												? 'bg-accent-soft border-transparent'
												: 'border-border-subtle hover:border-border-strong'
									} ${item.flag === 'reject' ? 'opacity-50' : ''}`}
								>
									<div className="bg-panel relative aspect-[4/3] w-full overflow-hidden">
										{item.thumbUrl ? (
											<img
												src={item.thumbUrl}
												alt={item.name}
												loading="lazy"
												className="h-full w-full object-contain"
											/>
										) : (
											<div className="text-ink-faint flex h-full w-full items-center justify-center text-[10px]">
												{tr('Loading…')}
											</div>
										)}
										<div className="absolute top-1.5 left-1.5">
											<ShootFlagBadge
												item={item}
												onTogglePick={() =>
													setItemFlag([item.id], item.flag === 'pick' ? 'none' : 'pick')
												}
												onToggleReject={() =>
													setItemFlag([item.id], item.flag === 'reject' ? 'none' : 'reject')
												}
											/>
										</div>
										{item.isRaw && (
											<span
												title={
													item.hasPairedJpeg
														? `${item.rawFormat ?? 'RAW'} + paired JPEG stacked`
														: `${item.rawFormat ?? 'RAW'} sensor file`
												}
												className="bg-surface/90 text-accent border-border-strong font-mono-num absolute bottom-1.5 left-1.5 rounded border px-1 py-0.5 text-[8.5px] font-semibold tracking-tight backdrop-blur-xs"
											>
												{item.rawFormat ?? 'RAW'}
												{item.hasPairedJpeg ? tr('+JPG') : ''}
											</span>
										)}
										{item.hasSidecar && (
											<span
												title={tr('Has .ilb sidecar')}
												className="bg-accent text-on-accent absolute top-1.5 right-1.5 rounded px-1 py-0.5 text-[9px] font-semibold"
											>
												{tr('IL')}
											</span>
										)}
									</div>
									<div className="border-border-subtle flex items-center justify-between gap-1 border-t px-2 py-1.5">
										<span className="truncate text-[10.5px] font-medium" title={item.name}>
											{item.name}
										</span>
										<RatingStars
											rating={item.rating}
											compact
											onRate={(r) => setItemRating([item.id], r)}
										/>
									</div>
								</div>
							)
						})}
					</div>
				)}
			</div>
		</div>
	)
}

export function ShootFilmstripDrawer() {
	const tr = useTr()
	const t = useT()
	const folderName = useShootStore((s) => s.folderName)
	const dirHandle = useShootStore((s) => s.dirHandle)
	const liveWatch = useShootStore((s) => s.liveWatch)
	const viewMode = useShootStore((s) => s.viewMode)
	const items = useShootStore((s) => s.items)
	const filter = useShootStore((s) => s.filter)
	const activeItemId = useShootStore((s) => s.activeItemId)
	const selectedItemIds = useShootStore((s) => s.selectedItemIds)

	const refreshFolder = useShootStore((s) => s.refreshFolder)
	const openShootItem = useShootStore((s) => s.openShootItem)
	const selectItem = useShootStore((s) => s.selectItem)
	const stepShootItem = useShootStore((s) => s.stepShootItem)
	const setViewMode = useShootStore((s) => s.setViewMode)
	const setItemRating = useShootStore((s) => s.setItemRating)
	const setItemFlag = useShootStore((s) => s.setItemFlag)
	const closeLibrary = useShootStore((s) => s.closeLibrary)

	const workspaceMode = useStudioStore((s) => s.workspaceMode)
	const shootStageMode = useStudioStore((s) => s.shootStageMode)
	const documents = useStudioStore((s) => s.documents)
	const activeDocId = useStudioStore((s) => s.activeDocId)
	const switchDocument = useStudioStore((s) => s.switchDocument)
	const openFolderWithPicker = useShootStore((s) => s.openFolderWithPicker)

	useEffect(() => {
		if (!liveWatch || !dirHandle) return
		const id = window.setInterval(() => {
			void refreshFolder(true)
		}, 2000)
		return () => window.clearInterval(id)
	}, [liveWatch, dirHandle, refreshFolder])

	if (!folderName) {
		if (workspaceMode !== 'shoot' || shootStageMode === 'grid') return null
		return (
			<section
				aria-label={tr('Shoot Filmstrip')}
				className="bg-panel border-border-subtle flex h-[68px] shrink-0 items-center justify-between gap-3 border-t px-3 text-[11px] select-none"
			>
				<div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto py-1">
					{documents.map((doc) => {
						const topRaster = [...doc.layers].reverse().find((l) => l.srcDataUrl)
						const isAct = doc.id === activeDocId
						return (
							<button
								key={doc.id}
								type="button"
								onClick={() => switchDocument(doc.id)}
								className={`bg-surface flex h-[50px] w-[76px] shrink-0 flex-col overflow-hidden rounded border ${
									isAct
										? 'border-border-strong ring-border-strong ring-1'
										: 'border-border-subtle hover:border-border-strong'
								}`}
							>
								<div className="checker-bg flex min-h-0 flex-1 items-center justify-center overflow-hidden">
									{topRaster?.srcDataUrl ? (
										<img
											src={topRaster.srcDataUrl}
											alt={doc.name}
											className="h-full w-full object-contain"
										/>
									) : (
										<span className="text-ink-faint text-[9px]">{doc.name}</span>
									)}
								</div>
							</button>
						)
					})}
				</div>
				{isDirectoryPickerSupported() && (
					<button
						type="button"
						onClick={() => void openFolderWithPicker()}
						className="ds-btn ds-btn-secondary h-6 shrink-0 gap-1.5 px-2.5 text-[10.5px]"
					>
						<FolderOpen className="text-accent h-3 w-3" aria-hidden="true" />
						<span>{tr('Open Shoot Folder…')}</span>
					</button>
				)}
			</section>
		)
	}

	if (workspaceMode === 'shoot' && shootStageMode === 'grid') return null

	if (viewMode === 'closed') {
		return (
			<div className="bg-toolbar border-border-subtle flex h-7 shrink-0 items-center justify-between border-t px-2.5 text-[11px] select-none">
				<div className="flex items-center gap-2">
					<FolderOpen className="text-accent h-3.5 w-3.5" aria-hidden="true" />
					<span className="font-medium">{folderName}</span>
					<span className="font-mono-num text-ink-muted">
						{items.length} {tr('shots')}
					</span>
				</div>
				<div className="flex items-center gap-1.5">
					<button
						type="button"
						onClick={() => setViewMode('strip')}
						className="ds-btn ds-btn-secondary h-5 px-2 text-[10px]"
					>
						{t('shootFilmstrip')}
					</button>
					<button
						type="button"
						onClick={() => setViewMode('grid')}
						className="ds-btn ds-btn-secondary h-5 px-2 text-[10px]"
					>
						{t('shootContactSheet')}
					</button>
					<button
						type="button"
						aria-label={t('shootClose')}
						onClick={closeLibrary}
						className="hover:bg-hover text-ink-muted rounded p-0.5"
					>
						<X className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>
			</div>
		)
	}

	if (viewMode === 'grid') return null

	const visible = filterAndSortShootItems(items, filter)
	const selectedSet = new Set(selectedItemIds)

	return (
		<section
			aria-label={t('shootLibrary')}
			className="bg-panel border-border-subtle flex shrink-0 flex-col border-t select-none"
		>
			<ShootToolbar isGrid={false} />
			<div className="flex h-[106px] items-center gap-1.5 px-2 py-1.5">
				<button
					type="button"
					aria-label={tr('Previous shot')}
					title={tr('Previous shot (Alt+Left)')}
					onClick={() => void stepShootItem(-1)}
					className="ds-btn ds-btn-secondary h-16 w-6 shrink-0 justify-center p-0"
				>
					<ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
				</button>

				<div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto overflow-y-hidden py-0.5">
					{visible.length === 0 ? (
						<span className="text-ink-muted px-2 text-[11px]">{t('shootEmptyFilter')}</span>
					) : (
						visible.map((item) => {
							const isActive = item.id === activeItemId
							const isSelected = selectedSet.has(item.id)
							return (
								<div
									key={item.id}
									onClick={(e) => {
										if (e.ctrlKey || e.metaKey || e.shiftKey) {
											selectItem(item.id, {
												toggle: e.ctrlKey || e.metaKey,
												range: e.shiftKey
											})
										} else {
											void openShootItem(item.id)
										}
									}}
									className={`bg-surface relative flex h-[92px] w-[112px] shrink-0 cursor-pointer flex-col overflow-hidden rounded border transition-colors ${
										isActive
											? 'border-border-strong ring-border-strong ring-1'
											: isSelected
												? 'bg-accent-soft border-transparent'
												: 'border-border-subtle hover:border-border-strong'
									} ${item.flag === 'reject' ? 'opacity-45' : ''}`}
								>
									<div className="bg-well relative flex-1 overflow-hidden">
										{item.thumbUrl ? (
											<img
												src={item.thumbUrl}
												alt={item.name}
												loading="lazy"
												className="h-full w-full object-contain"
											/>
										) : (
											<div className="text-ink-faint flex h-full w-full items-center justify-center text-[9px]">
												…
											</div>
										)}
										<div className="absolute top-1 left-1">
											<ShootFlagBadge
												item={item}
												onTogglePick={() =>
													setItemFlag([item.id], item.flag === 'pick' ? 'none' : 'pick')
												}
												onToggleReject={() =>
													setItemFlag([item.id], item.flag === 'reject' ? 'none' : 'reject')
												}
											/>
										</div>
										{item.isRaw && (
											<span
												title={
													item.hasPairedJpeg
														? `${item.rawFormat ?? 'RAW'} + paired JPEG stacked`
														: `${item.rawFormat ?? 'RAW'} sensor file`
												}
												className="bg-surface/90 text-accent border-border-strong font-mono-num absolute bottom-1 left-1 rounded border px-1 text-[8px] font-semibold tracking-tight backdrop-blur-xs"
											>
												{item.rawFormat ?? 'RAW'}
												{item.hasPairedJpeg ? tr('+JPG') : ''}
											</span>
										)}
										{item.hasSidecar && (
											<span
												title={tr('Has .ilb sidecar')}
												className="bg-accent text-on-accent absolute top-1 right-1 rounded px-1 text-[8.5px] font-semibold"
											>
												{tr('IL')}
											</span>
										)}
									</div>
									<div className="border-border-subtle flex items-center justify-between gap-1 border-t px-1.5 py-0.5">
										<span className="truncate text-[9.5px]" title={item.name}>
											{item.name}
										</span>
										<RatingStars
											rating={item.rating}
											compact
											onRate={(r) => setItemRating([item.id], r)}
										/>
									</div>
								</div>
							)
						})
					)}
				</div>

				<button
					type="button"
					aria-label={tr('Next shot')}
					title={tr('Next shot (Alt+Right)')}
					onClick={() => void stepShootItem(1)}
					className="ds-btn ds-btn-secondary h-16 w-6 shrink-0 justify-center p-0"
				>
					<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
				</button>
			</div>
		</section>
	)
}
