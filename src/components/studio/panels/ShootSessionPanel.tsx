// Shoot Persona Left Dock — Tether/Folder Session & Session Looks Rack
// --------------------------------------------------------------------
// Description: Capture One-style session controller with live folder watching,
// auto-newest jump, culling counters, and 1-click Session Look presets & batch sync.

import {
	ArrowUpRight,
	BookmarkPlus,
	Check,
	Copy,
	FolderOpen,
	Radio,
	RefreshCw,
	Sparkles,
	Trash2
} from 'lucide-react'
import { useRef, useState } from 'react'
import { useT, useTr } from '../../../lib/i18n'
import { formatExifSummary } from '../../../lib/raw/rawFormats'
import { isDirectoryPickerSupported, type ShootLookPreset } from '../../../lib/shootLibrary'
import { useShootStore } from '../../../store/shootStore'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { useTetherStore } from '../../../store/tetherStore'
import { TetherDeckPanel } from './TetherDeckPanel'

export function ShootSessionPanel() {
	const tr = useTr()
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const updateLayerAdjustments = useStudioStore((s) => s.updateLayerAdjustments)
	const updateLayerRawDevelop = useStudioStore((s) => s.updateLayerRawDevelop)
	const commitHistory = useStudioStore((s) => s.commitHistory)
	const showToast = useStudioStore((s) => s.showToast)

	const folderName = useShootStore((s) => s.folderName)
	const items = useShootStore((s) => s.items)
	const activeItemId = useShootStore((s) => s.activeItemId)
	const selectedItemIds = useShootStore((s) => s.selectedItemIds)
	const filter = useShootStore((s) => s.filter)
	const liveWatch = useShootStore((s) => s.liveWatch)
	const autoSelectNewest = useShootStore((s) => s.autoSelectNewest)
	const scanning = useShootStore((s) => s.scanning)
	const copiedLook = useShootStore((s) => s.copiedLook)
	const savedLooks = useShootStore((s) => s.savedLooks)

	const openFolderWithPicker = useShootStore((s) => s.openFolderWithPicker)
	const openFolderFromFileList = useShootStore((s) => s.openFolderFromFileList)
	const refreshFolder = useShootStore((s) => s.refreshFolder)
	const setFilter = useShootStore((s) => s.setFilter)
	const setLiveWatch = useShootStore((s) => s.setLiveWatch)
	const setAutoSelectNewest = useShootStore((s) => s.setAutoSelectNewest)
	const copyLookFromActiveDoc = useShootStore((s) => s.copyLookFromActiveDoc)
	const applyCopiedLookToItems = useShootStore((s) => s.applyCopiedLookToItems)
	const saveCurrentLookPreset = useShootStore((s) => s.saveCurrentLookPreset)
	const deleteSavedLookPreset = useShootStore((s) => s.deleteSavedLookPreset)
	const applyLookPresetToItems = useShootStore((s) => s.applyLookPresetToItems)
	const sendItemToCompose = useShootStore((s) => s.sendItemToCompose)
	const tetherConnected = useTetherStore((s) => s.cameraState.connected)
	const tetherTransport = useTetherStore((s) => s.cameraState.device?.transport ?? null)
	const isPhysicalTether = tetherConnected && tetherTransport !== 'virtual-demo'

	const folderInputRef = useRef<HTMLInputElement>(null)
	const [addingLook, setAddingLook] = useState(false)
	const [lookName, setLookName] = useState('')

	const picksCount = items.filter((i) => i.flag === 'pick').length
	const rejectedCount = items.filter((i) => i.flag === 'reject').length
	const rated3PlusCount = items.filter((i) => i.rating >= 3 && i.flag !== 'reject').length
	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const activeShootItem = items.find((i) => i.id === activeItemId)
	const activeExif = selectedLayer?.rawSpec?.exif ?? activeShootItem?.exif
	const activeExifLine = formatExifSummary(activeExif)
	const activeRawBadge = selectedLayer?.rawSpec?.format ?? activeShootItem?.rawFormat

	const handleOpenFolder = async () => {
		if (isDirectoryPickerSupported()) {
			const ok = await openFolderWithPicker()
			if (ok) return
		}
		folderInputRef.current?.click()
	}

	const applyLookToTarget = async (look: ShootLookPreset) => {
		// Always apply directly to the active document's selected raster layer so Looks work even without a folder open
		if (selectedLayer) {
			updateLayerAdjustments(selectedLayer.id, { ...look.adjustments }, false)
			if (look.rawDevelop && selectedLayer.rawSpec) {
				updateLayerRawDevelop(selectedLayer.id, { ...look.rawDevelop }, false)
			}
			commitHistory(`Look: ${look.name}`, 'layer')
		}
		if (items.length > 0) {
			const targets =
				selectedItemIds.length > 0
					? selectedItemIds
					: items.filter((i) => i.flag === 'pick').map((i) => i.id)
			if (targets.length > 1) {
				await applyLookPresetToItems(look, targets)
				return
			}
		}
		showToast(`Applied "${look.name}"`, 'success')
	}

	const syncTargetIds =
		selectedItemIds.length > 0
			? selectedItemIds
			: items.filter((i) => i.flag === 'pick').map((i) => i.id)

	return (
		<div className="space-y-3 text-[11px]">
			<input
				ref={folderInputRef}
				type="file"
				multiple
				{...({ webkitdirectory: '' } as Record<string, string>)}
				className="hidden"
				onChange={(e) => {
					if (e.target.files?.length) void openFolderFromFileList(e.target.files)
					e.target.value = ''
				}}
			/>

			{/* Live Camera Tethering Deck */}
			<TetherDeckPanel />

			{/* Shoot Folder & Watch */}
			<section className="space-y-2">
				<div className="flex items-center justify-between">
					<span className="text-ink-muted flex items-center gap-1.5 text-[10px] font-semibold tracking-wide uppercase">
						<span>{tr('Capture Session')}</span>
						{isPhysicalTether && folderName && (
							<span
								title={tr('Camera tether automatically saves incoming RAW/JPEG shots here')}
								className="bg-accent-soft text-accent-ink rounded px-1 py-px text-[8.5px] font-semibold normal-case"
							>
								{tr('Auto-Linked')}
							</span>
						)}
					</span>
					{folderName && (
						<button
							type="button"
							title={tr('Rescan shoot folder')}
							aria-label={tr('Rescan shoot folder')}
							disabled={scanning}
							onClick={() => void refreshFolder(false)}
							className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5 disabled:opacity-40"
						>
							<RefreshCw
								className={`h-3 w-3 ${scanning ? 'animate-spin' : ''}`}
								aria-hidden="true"
							/>
						</button>
					)}
				</div>

				<button
					type="button"
					title={
						folderName
							? `${folderName} — click to change folder`
							: tr('Pick a Shoot Session folder')
					}
					onClick={() => void handleOpenFolder()}
					className="border-border-strong bg-surface hover:bg-hover flex h-7 w-full items-center justify-between gap-2 rounded border px-2.5 text-[11px] font-medium"
				>
					<span className="flex min-w-0 items-center gap-1.5">
						<FolderOpen className="text-accent h-3.5 w-3.5 shrink-0" aria-hidden="true" />
						<span className="truncate">{folderName || tr('Open Shoot Folder…')}</span>
					</span>
					{items.length > 0 ? (
						<span className="font-mono-num text-ink-muted shrink-0 text-[10px]">
							{items.length}
						</span>
					) : folderName ? (
						<span className="text-ink-faint shrink-0 text-[9.5px]">{tr('Change')}</span>
					) : null}
				</button>

				{!isPhysicalTether && (
					<div className="flex items-center justify-between gap-2">
						<button
							type="button"
							aria-pressed={liveWatch}
							disabled={!folderName}
							title={tr('Poll the open folder every 2s for photos written by external apps')}
							onClick={() => setLiveWatch(!liveWatch)}
							className={`flex h-6 flex-1 items-center justify-center gap-1 rounded border px-1.5 text-[10.5px] transition-colors disabled:opacity-45 ${
								liveWatch
									? 'bg-accent-soft text-accent-ink border-transparent font-medium'
									: 'border-border-subtle bg-surface hover:bg-hover'
							}`}
						>
							<Radio className={`h-3 w-3 ${liveWatch ? 'animate-pulse' : ''}`} aria-hidden="true" />
							<span>{tr('Watch Folder')}</span>
						</button>
						<label
							htmlFor="shoot-auto-newest"
							className="flex cursor-pointer items-center gap-1.5 text-[10.5px]"
						>
							<input
								id="shoot-auto-newest"
								name="shootAutoNewest"
								type="checkbox"
								checked={autoSelectNewest}
								disabled={!folderName}
								onChange={(e) => setAutoSelectNewest(e.target.checked)}
							/>
							<span>{tr('Auto-Newest')}</span>
						</label>
					</div>
				)}

				{/* Culling Filter Counters */}
				<div className="grid grid-cols-4 gap-1">
					<button
						type="button"
						aria-pressed={filter.flag === 'all' && filter.minRating === 0}
						onClick={() => setFilter({ flag: 'all', minRating: 0 })}
						className={`flex flex-col items-center rounded border py-1 transition-colors ${
							filter.flag === 'all' && filter.minRating === 0
								? 'bg-accent-soft text-accent-ink border-transparent font-semibold'
								: 'border-border-subtle bg-surface hover:bg-hover'
						}`}
					>
						<span className="font-mono-num text-[11px]">{items.length}</span>
						<span className="text-[9px]">{tr('All')}</span>
					</button>
					<button
						type="button"
						aria-pressed={filter.flag === 'pick'}
						onClick={() => setFilter({ flag: filter.flag === 'pick' ? 'all' : 'pick' })}
						className={`flex flex-col items-center rounded border py-1 transition-colors ${
							filter.flag === 'pick'
								? 'bg-accent-soft text-accent-ink border-transparent font-semibold'
								: 'border-border-subtle bg-surface hover:bg-hover'
						}`}
					>
						<span className="font-mono-num text-[11px]">{picksCount}</span>
						<span className="text-[9px]">{tr('Picks (P)')}</span>
					</button>
					<button
						type="button"
						aria-pressed={filter.minRating >= 3}
						onClick={() => setFilter({ minRating: filter.minRating >= 3 ? 0 : 3 })}
						className={`flex flex-col items-center rounded border py-1 transition-colors ${
							filter.minRating >= 3
								? 'bg-accent-soft text-accent-ink border-transparent font-semibold'
								: 'border-border-subtle bg-surface hover:bg-hover'
						}`}
					>
						<span className="font-mono-num text-[11px]">{rated3PlusCount}</span>
						<span className="text-[9px]">★3+</span>
					</button>
					<button
						type="button"
						aria-pressed={filter.flag === 'reject'}
						onClick={() => setFilter({ flag: filter.flag === 'reject' ? 'all' : 'reject' })}
						className={`flex flex-col items-center rounded border py-1 ${
							filter.flag === 'reject'
								? 'bg-accent-soft text-accent border-transparent font-semibold'
								: 'border-border-subtle bg-surface hover:bg-hover'
						}`}
					>
						<span className="font-mono-num text-[11px]">{rejectedCount}</span>
						<span className="text-[9px]">{tr('Rej (X)')}</span>
					</button>
				</div>

				{(activeExifLine || activeRawBadge) && (
					<div
						className="border-border-subtle bg-surface/70 flex items-center justify-between gap-1.5 rounded border px-2 py-1 text-[10px]"
						title={activeExifLine || activeShootItem?.name}
					>
						<span className="text-ink-muted min-w-0 truncate">
							{activeExifLine || activeShootItem?.name}
						</span>
						{activeRawBadge && (
							<span className="font-mono-num text-accent bg-accent-soft shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold">
								{activeRawBadge}
								{activeShootItem?.hasPairedJpeg ? tr('+JPG') : ''}
							</span>
						)}
					</div>
				)}

				{items.length > 0 && (
					<button
						type="button"
						onClick={() => void sendItemToCompose(activeItemId ?? selectedItemIds[0])}
						className="ds-btn ds-btn-primary h-7 w-full justify-center gap-1.5 text-[11px]"
					>
						<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('shootSendToCompose')}</span>
					</button>
				)}
			</section>

			{/* Session Looks & Batch Sync */}
			<section className="border-border-subtle space-y-2 border-t pt-2.5">
				<div className="flex items-center justify-between">
					<span className="text-ink-muted text-[10px] font-semibold tracking-wide uppercase">
						{tr('Session Looks (')}
						{savedLooks.length})
					</span>
					<button
						type="button"
						title={tr('Save current layer grading as a reusable Session Look')}
						onClick={() => setAddingLook((v) => !v)}
						className="border-border-subtle bg-surface hover:bg-hover flex h-5 items-center gap-1 rounded border px-1.5 text-[10px]"
					>
						<BookmarkPlus className="h-2.5 w-2.5" aria-hidden="true" />
						<span>{tr('Save Look')}</span>
					</button>
				</div>

				<div className="flex gap-1.5">
					<button
						type="button"
						onClick={copyLookFromActiveDoc}
						className="border-border-subtle bg-surface hover:bg-hover flex h-6 flex-1 items-center justify-center gap-1 rounded border text-[10.5px]"
					>
						<Copy className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Copy Grade')}</span>
					</button>
					<button
						type="button"
						disabled={!copiedLook || syncTargetIds.length === 0}
						title={tr('Sync copied grade to selected shots (or all Picks)')}
						onClick={() => void applyCopiedLookToItems(syncTargetIds)}
						className="ds-btn ds-btn-secondary h-6 flex-1 px-1.5 text-[10.5px] disabled:opacity-45"
					>
						<Check className="h-3 w-3" aria-hidden="true" />
						<span>
							{tr('Sync (')}
							{syncTargetIds.length})
						</span>
					</button>
				</div>

				{addingLook && (
					<div className="border-border-subtle bg-surface flex items-center gap-1 rounded border p-1.5">
						<input
							type="text"
							value={lookName}
							onChange={(e) => setLookName(e.target.value)}
							placeholder={tr('Look name…')}
							className="bg-panel border-border-subtle h-6 min-w-0 flex-1 rounded border px-1.5 text-[10.5px]"
						/>
						<button
							type="button"
							onClick={() => {
								saveCurrentLookPreset(lookName)
								setLookName('')
								setAddingLook(false)
							}}
							className="ds-btn ds-btn-primary h-6 shrink-0 px-2 text-[10px]"
						>
							{tr('Save')}
						</button>
					</div>
				)}

				<div className="space-y-1">
					{savedLooks.map((look, idx) => {
						const isBuiltIn = idx < 4
						return (
							<div
								key={`${look.name}-${idx}`}
								className="border-border-subtle bg-surface hover:bg-hover/70 flex items-center justify-between gap-1 rounded border px-2 py-1"
							>
								<button
									type="button"
									onClick={() => void applyLookToTarget(look)}
									className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
								>
									<Sparkles className="text-accent h-3 w-3 shrink-0" aria-hidden="true" />
									<span className="truncate font-medium">{look.name}</span>
								</button>
								{!isBuiltIn && (
									<button
										type="button"
										aria-label={`Delete look ${look.name}`}
										onClick={() => deleteSavedLookPreset(look.name)}
										className="text-ink-faint hover:text-danger rounded p-0.5"
									>
										<Trash2 className="h-3 w-3" aria-hidden="true" />
									</button>
								)}
							</div>
						)
					})}
				</div>
			</section>
		</div>
	)
}
