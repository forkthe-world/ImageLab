// Bottom Timeline & '/' Command Bar
// -----------------------------------
// Description: Two-row bottom bar with non-destructive op history strip and fuzzy '/' command bar + status readout.

import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Terminal } from 'lucide-react'
import { Fragment, useRef, useState, type RefObject } from 'react'
import {
	PALETTE_COMMANDS,
	buildDynamicLayerCommands,
	matchCommands,
	type PaletteCommand
} from '../../lib/commandPalette'
import { useT } from '../../lib/i18n'
import { formatUsd } from '../../lib/pricing'
import { isDirectoryPickerSupported } from '../../lib/shootLibrary'
import { useShootStore } from '../../store/shootStore'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import type { ToolId } from '../../lib/types'
import { HISTORY_OP_ACCENT, HistoryOpIcon } from './StudioIcons'

const TOOL_HINTS: Record<ToolId, string> = {
	select: 'Drag move · Corners resize (Shift aspect) · Top handle rotate · Double-click text',
	marquee:
		'Drag select (Shift+M Rect/Ellipse/Lasso · Shift square · Alt center) · Ctrl+J layer · Del clear',
	crop: 'Drag corners/edges to crop or expand · Drag inside to pan frame · Enter apply · Esc cancel',
	hand: 'Drag to pan canvas · Scroll to zoom',
	zoom: 'Click zoom in · Alt+Click zoom out',
	'mask-brush': 'Paint edit zone (Red Quick Mask) · [ / ] brush size',
	'mask-eraser': 'Erase layer pixels (or red AI mask strokes) · [ / ] brush size',
	paint: 'Paint on raster layer (supports stylus pressure & symmetry) · [ / ] size',
	shape: 'Drag to draw crisp vector shape (Shift locks square)',
	doodle: 'Sketch visual guide for NB3 · [ / ] size',
	cutout: 'Click Run in AI Studio to extract RGBA cutout',
	text: 'Click anywhere on canvas to place live text',
	light: 'Drag XY · Shift+drag or Alt+wheel Z height · Double-click add light',
	eyedropper: 'Click canvas to sample pixel HEX',
	wipe: 'Drag divider to compare before / after'
}

type Props = {
	commandInputRef: RefObject<HTMLInputElement | null>
}

export function BottomBar({ commandInputRef }: Props) {
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const activeTool = useStudioStore((s) => s.activeTool)
	const cursorPos = useStudioStore((s) => s.cursorPos)
	const zoom = useStudioStore((s) => s.zoom)
	const backend = useStudioStore((s) => s.compositorBackend)
	const settings = useStudioStore((s) => s.settings)
	const sessionSpendUsd = useStudioStore((s) => s.sessionSpendUsd)
	const eyedropperHex = useStudioStore((s) => s.eyedropperHex)
	const autosaveState = useStudioStore((s) => s.autosaveState)

	const jumpToHistory = useStudioStore((s) => s.jumpToHistory)
	const openHistoryFeature = useStudioStore((s) => s.openHistoryFeature)
	const undo = useStudioStore((s) => s.undo)
	const redo = useStudioStore((s) => s.redo)
	const setWorkspaceMode = useStudioStore((s) => s.setWorkspaceMode)
	const setWipeEnabled = useStudioStore((s) => s.setWipeEnabled)
	const addTextLayer = useStudioStore((s) => s.addTextLayer)
	const requestFitView = useStudioStore((s) => s.requestFitView)
	const updateSettings = useStudioStore((s) => s.updateSettings)
	const initDemo = useStudioStore((s) => s.initDemo)
	const setExportOpen = useStudioStore((s) => s.setExportOpen)
	const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen)
	const setNewDocOpen = useStudioStore((s) => s.setNewDocOpen)
	const setCropDialogOpen = useStudioStore((s) => s.setCropDialogOpen)
	const setPatternDialogOpen = useStudioStore((s) => s.setPatternDialogOpen)
	const setScopesOpen = useStudioStore((s) => s.setScopesOpen)
	const setShortcutsOpen = useStudioStore((s) => s.setShortcutsOpen)
	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const selectLayer = useStudioStore((s) => s.selectLayer)
	const applyLightingPreset = useStudioStore((s) => s.applyLightingPreset)
	const generatePbrMap = useStudioStore((s) => s.generatePbrMap)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)
	const openFolderWithPicker = useShootStore((s) => s.openFolderWithPicker)

	const [query, setQuery] = useState('')
	const [openList, setOpenList] = useState(false)
	const [activeIdx, setActiveIdx] = useState(0)
	const [hoveredOp, setHoveredOp] = useState<{ idx: number; leftPx: number } | null>(null)
	const footerRef = useRef<HTMLElement>(null)

	const dynamicLayerCommands = buildDynamicLayerCommands(activeDoc.layers)
	const matches = openList
		? matchCommands(query, PALETTE_COMMANDS, dynamicLayerCommands).filter(
				(c) => import.meta.env.DEV || (c.id !== 'demo-mug' && c.id !== 'demo-sol')
			)
		: []
	const activeOp = activeDoc.history[activeDoc.historyIndex]
	const canUndo = activeDoc.historyIndex > 0
	const canRedo = activeDoc.historyIndex < activeDoc.history.length - 1

	const accentBarClass: Record<'accent' | 'neutral', string> = {
		accent: 'bg-accent',
		neutral: 'bg-border-strong'
	}

	const showOpTooltip = (idx: number, el: HTMLElement) => {
		const fRect = footerRef.current?.getBoundingClientRect()
		const eRect = el.getBoundingClientRect()
		const relLeft = fRect ? eRect.left - fRect.left : eRect.left
		const maxLeft = (fRect?.width ?? 800) - 210
		setHoveredOp({ idx, leftPx: Math.max(8, Math.min(maxLeft, relLeft)) })
	}

	const runCommand = (cmd: PaletteCommand) => {
		setQuery('')
		setOpenList(false)
		setActiveIdx(0)
		if (cmd.id.startsWith('select-layer:') && cmd.payload) {
			selectLayer(cmd.payload)
			return
		}
		if (cmd.id.startsWith('tool:') && cmd.payload) {
			setActiveTool(cmd.payload as ToolId)
			return
		}
		if (cmd.id.startsWith('preset:') && cmd.payload) {
			applyLightingPreset(cmd.payload as 'studio' | 'golden' | 'cyber' | 'noir' | 'flat')
			return
		}
		switch (cmd.id) {
			case 'ai-delight':
				if (activeDoc.selectedLayerId) {
					void generatePbrMap(activeDoc.selectedLayerId, 'albedo', '1K')
				}
				break
			case 'new-project':
				setNewDocOpen(true)
				break
			case 'open-shoot':
				if (isDirectoryPickerSupported()) {
					void openFolderWithPicker()
				}
				break
			case 'crop-resize':
				setCropDialogOpen(true)
				break
			case 'pattern-maker':
				setPatternDialogOpen(true)
				break
			case 'toggle-scopes':
				setScopesOpen(!useStudioStore.getState().scopesOpen)
				break
			case 'shortcuts':
				setShortcutsOpen(true)
				break
			case 'explode':
			case 'normals':
			case 'depth':
			case 'cutout':
				void executeAiAction({
					action: cmd.id,
					prompt: cmd.id === 'explode' ? 'Decompose into background and foreground layers' : '',
					resolution: settings.defaultResolution,
					aspectRatio: activeDoc.aspectRatio,
					transparent: true,
					effort: settings.defaultEffort,
					webSearch: false,
					continueConversation: false,
					bytePreserveMask: true,
					layerCount: 3
				})
				break
			case 'upscale-4k':
				void executeAiAction({
					action: 'upscale',
					prompt: '',
					resolution: '4K',
					aspectRatio: activeDoc.aspectRatio,
					transparent: false,
					effort: 'minimal',
					webSearch: false,
					continueConversation: false,
					bytePreserveMask: false
				})
				break
			case 'relight':
				setWorkspaceMode('relight')
				break
			case 'wipe':
				setWipeEnabled(!useStudioStore.getState().wipeEnabled)
				break
			case 'add-text':
				addTextLayer('IMAGELAB')
				break
			case 'fit-view':
				requestFitView()
				break
			case 'toggle-theme':
				updateSettings({ colorScheme: settings.colorScheme === 'dark' ? 'light' : 'dark' })
				break
			case 'demo-mug':
				void initDemo('mug')
				break
			case 'demo-sol':
				void initDemo('sol')
				break
			case 'export':
				setExportOpen(true)
				break
			case 'settings':
				setSettingsOpen(true)
				break
		}
	}

	return (
		<footer
			ref={footerRef}
			className="bg-toolbar border-border-subtle relative flex shrink-0 flex-col border-t text-[11px] select-none"
		>
			{/* Floating Fusion 360 Timeline Tooltip */}
			{hoveredOp && activeDoc.history[hoveredOp.idx] && (
				<div
					style={{ left: hoveredOp.leftPx }}
					className="ds-tooltip absolute bottom-[62px] z-50 flex items-center gap-2 whitespace-nowrap"
				>
					<span className="font-semibold">
						{activeDoc.history[hoveredOp.idx].label}
						{(activeDoc.history[hoveredOp.idx].mergeCount ?? 1) > 1 && (
							<span className="font-mono-num text-ink-muted ml-1">
								×{activeDoc.history[hoveredOp.idx].mergeCount}
							</span>
						)}
					</span>
					<span className="font-mono-num text-ink-faint text-[10px]">
						#{hoveredOp.idx + 1}/{activeDoc.history.length}
					</span>
					{typeof activeDoc.history[hoveredOp.idx].costUsd === 'number' &&
						activeDoc.history[hoveredOp.idx].costUsd! > 0 && (
							<span className="font-mono-num text-accent text-[10px] font-semibold">
								{formatUsd(activeDoc.history[hoveredOp.idx].costUsd!)}
							</span>
						)}
					<span className="text-ink-faint text-[9.5px]">· {t('historyEditHint')}</span>
				</div>
			)}

			{/* Row 1: Fusion 360 Parametric History Timeline */}
			<div className="border-border-subtle flex h-8 items-center gap-1.5 border-b px-2">
				{/* Micro transport controls */}
				<div className="flex shrink-0 items-center gap-0.5">
					<button
						type="button"
						aria-label="Jump to start"
						title="Jump to start"
						disabled={!canUndo}
						onClick={() => jumpToHistory(0)}
						className="ds-btn ds-btn-ghost h-5 w-5 rounded p-0 disabled:opacity-35"
					>
						<ChevronsLeft className="h-3 w-3" aria-hidden="true" />
					</button>
					<button
						type="button"
						aria-label={t('undo')}
						title={`${t('undo')} (Ctrl+Z)`}
						disabled={!canUndo}
						onClick={undo}
						className="ds-btn ds-btn-ghost h-5 w-5 rounded p-0 disabled:opacity-35"
					>
						<ChevronLeft className="h-3 w-3" aria-hidden="true" />
					</button>
					<span className="font-mono-num text-ink-muted px-1 text-[10px]">
						{activeDoc.historyIndex + 1}/{activeDoc.history.length}
					</span>
					<button
						type="button"
						aria-label={t('redo')}
						title={`${t('redo')} (Ctrl+Shift+Z)`}
						disabled={!canRedo}
						onClick={redo}
						className="ds-btn ds-btn-ghost h-5 w-5 rounded p-0 disabled:opacity-35"
					>
						<ChevronRight className="h-3 w-3" aria-hidden="true" />
					</button>
					<button
						type="button"
						aria-label="Jump to latest"
						title="Jump to latest"
						disabled={!canRedo}
						onClick={() => jumpToHistory(activeDoc.history.length - 1)}
						className="ds-btn ds-btn-ghost h-5 w-5 rounded p-0 disabled:opacity-35"
					>
						<ChevronsRight className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>

				<span className="bg-border-subtle h-4 w-px shrink-0" aria-hidden="true" />

				{/* Parametric feature icon track */}
				<div
					className="flex min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-x-auto overflow-y-hidden py-0.5"
					onMouseLeave={() => setHoveredOp(null)}
				>
					{activeDoc.history.map((op, idx) => {
						const isCurrent = idx === activeDoc.historyIndex
						const isFuture = idx > activeDoc.historyIndex
						const accent = HISTORY_OP_ACCENT[op.kind]
						const hasCost = typeof op.costUsd === 'number' && op.costUsd > 0
						return (
							<Fragment key={op.id}>
								<button
									type="button"
									aria-label={`${op.label}${hasCost ? ` (${formatUsd(op.costUsd!)})` : ''}`}
									aria-current={isCurrent ? 'step' : undefined}
									onClick={() => openHistoryFeature(idx)}
									onMouseEnter={(e) => showOpTooltip(idx, e.currentTarget)}
									onFocus={(e) => showOpTooltip(idx, e.currentTarget)}
									onBlur={() => setHoveredOp(null)}
									className={`ds-timeline-tile ${isCurrent ? 'is-current' : ''} ${
										isFuture ? 'is-future' : ''
									}`}
								>
									<HistoryOpIcon kind={op.kind} className="h-4 w-4" />
									<span
										className={`absolute right-0.5 bottom-0 left-0.5 h-[2px] rounded-full ${accentBarClass[accent]}`}
										aria-hidden="true"
									/>
									{hasCost && (
										<span
											className="bg-accent absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full"
											aria-hidden="true"
										/>
									)}
								</button>
								{isCurrent && <span className="ds-rollback-pin" title="Rollback marker" />}
							</Fragment>
						)
					})}
				</div>

				{/* Active feature summary readout */}
				{activeOp && (
					<div className="ds-badge max-w-[200px] shrink-0">
						<span className="text-ink truncate">
							{activeOp.label}
							{(activeOp.mergeCount ?? 1) > 1 && (
								<span className="font-mono-num text-ink-muted ml-1">×{activeOp.mergeCount}</span>
							)}
						</span>
						{typeof activeOp.costUsd === 'number' && activeOp.costUsd > 0 && (
							<span className="font-mono-num text-accent shrink-0">
								{formatUsd(activeOp.costUsd)}
							</span>
						)}
					</div>
				)}
			</div>

			{/* Row 2: '/' Fuzzy Command Bar + Status Strip */}
			<div className="relative flex h-8 items-center justify-between gap-3 px-2">
				<div className="relative flex min-w-0 flex-1 items-center gap-1.5">
					<Terminal className="text-ink-muted h-3.5 w-3.5 shrink-0" aria-hidden="true" />
					<input
						ref={commandInputRef}
						type="text"
						name="imagelab-command-bar"
						autoComplete="off"
						spellCheck={false}
						value={query}
						placeholder={t('commandPlaceholder')}
						onFocus={() => {
							setOpenList(true)
							setActiveIdx(0)
						}}
						onBlur={() => setTimeout(() => setOpenList(false), 150)}
						onChange={(e) => {
							setQuery(e.target.value)
							setOpenList(true)
							setActiveIdx(0)
						}}
						onKeyDown={(e) => {
							if (e.key === 'ArrowDown' && matches.length > 0) {
								e.preventDefault()
								setActiveIdx((idx) => (idx + 1) % matches.length)
							} else if (e.key === 'ArrowUp' && matches.length > 0) {
								e.preventDefault()
								setActiveIdx((idx) => (idx - 1 + matches.length) % matches.length)
							} else if (e.key === 'Enter' && matches.length > 0) {
								e.preventDefault()
								const chosen = matches[Math.min(activeIdx, matches.length - 1)]
								if (chosen) runCommand(chosen)
							} else if (e.key === 'Escape') {
								setOpenList(false)
								e.currentTarget.blur()
							}
						}}
						className="bg-surface border-border-subtle w-full max-w-md rounded border px-2 py-0.5 text-xs"
					/>

					{openList && matches.length > 0 && (
						<div className="floating-panel absolute bottom-8 left-5 z-40 max-h-60 w-96 overflow-y-auto p-1">
							{matches.map((cmd, idx) => (
								<button
									key={cmd.id}
									type="button"
									onMouseDown={(e) => {
										e.preventDefault()
										runCommand(cmd)
									}}
									className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-xs ${
										idx === activeIdx ? 'bg-accent-soft text-accent font-medium' : 'hover:bg-hover'
									}`}
								>
									<span className="truncate">{cmd.label}</span>
									<span className="flex shrink-0 items-center gap-1.5">
										<span className="text-ink-faint text-[9.5px] uppercase">{cmd.category}</span>
										{cmd.shortcut && (
											<kbd className="text-ink-faint font-mono text-[10px]">{cmd.shortcut}</kbd>
										)}
									</span>
								</button>
							))}
						</div>
					)}
				</div>

				{/* Contextual Tool Hint */}
				<span className="text-ink-faint hidden truncate text-[11px] xl:inline">
					{TOOL_HINTS[activeTool]}
				</span>

				{/* Status Strip */}
				<div className="font-mono-num text-ink-muted flex shrink-0 items-center gap-3">
					{eyedropperHex && (
						<span className="flex items-center gap-1">
							<span
								className="border-border-strong inline-block h-2.5 w-2.5 rounded-sm border"
								style={{ backgroundColor: eyedropperHex }}
							/>
							{eyedropperHex}
						</span>
					)}
					<span>
						{cursorPos.x}, {cursorPos.y} px
					</span>
					<span>
						{activeDoc.width}×{activeDoc.height}
					</span>
					<span>{Math.round(zoom * 100)}%</span>
					{autosaveState.status === 'saving' && (
						<span className="text-ink-faint">{t('autosaveSaving')}</span>
					)}
					{autosaveState.status === 'saved' && autosaveState.savedAt && (
						<span
							className="text-ink-muted flex items-center gap-1"
							title={new Date(autosaveState.savedAt).toLocaleString()}
						>
							<span className="bg-accent inline-block h-1.5 w-1.5 rounded-full" />
							<span>
								{t('autosaveSaved')}{' '}
								{new Date(autosaveState.savedAt).toLocaleTimeString([], {
									hour: '2-digit',
									minute: '2-digit'
								})}
							</span>
						</span>
					)}
					{autosaveState.status === 'error' && (
						<span className="text-danger" title={autosaveState.error}>
							{t('autosaveError')}
						</span>
					)}
					<span className="text-ink-muted uppercase">{backend}</span>
					<span className="uppercase">{settings.provider}</span>
					<span>{formatUsd(sessionSpendUsd)}</span>
				</div>
			</div>
		</footer>
	)
}
