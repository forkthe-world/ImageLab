// Editorial Paragraph & Character Style Sheets Dock Panel (M2)
// ------------------------------------------------------------
// Description: Compact Atelier frosted-glass dock for managing reusable Paragraph Styles
// (Heading 1, Deck, Body, Pull Quote, Caption, Folio) and Character Styles (Emphasis, Strong,
// Copper Accent, Small Caps). Edits cascade immediately across all linked threaded stories.

import {
	AlignCenter,
	AlignJustify,
	AlignLeft,
	AlignRight,
	Frame,
	List,
	ListOrdered,
	Plus,
	Table2,
	Trash2,
	Type
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
	getEffectiveCharacterStyles,
	getEffectiveParagraphStyles,
	type CharacterStyleDef,
	type ParagraphStyleDef
} from '../../../lib/editorial'
import { makeId } from '../../../lib/id'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { useTr } from '../../../lib/i18n'

const EDITORIAL_FONTS = [
	'DM Serif Display',
	'Libre Baskerville',
	'Raleway',
	'Source Code Pro',
	'Georgia',
	'Times New Roman',
	'Arial'
] as const

export function TextStylesPanel() {
	const tr = useTr()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const editingStoryState = useStudioStore((s) => s.editingStoryState)

	const createStoryFrame = useStudioStore((s) => s.createStoryFrame)
	const createPictureFrame = useStudioStore((s) => s.createPictureFrame)
	const createEditorialTableLayer = useStudioStore((s) => s.createEditorialTableLayer)
	const applyParagraphStyleToStory = useStudioStore((s) => s.applyParagraphStyleToStory)
	const applyCharacterStyleToStory = useStudioStore((s) => s.applyCharacterStyleToStory)
	const upsertParagraphStyle = useStudioStore((s) => s.upsertParagraphStyle)
	const deleteParagraphStyle = useStudioStore((s) => s.deleteParagraphStyle)
	const upsertCharacterStyle = useStudioStore((s) => s.upsertCharacterStyle)
	const deleteCharacterStyle = useStudioStore((s) => s.deleteCharacterStyle)

	const pStyles = useMemo(() => getEffectiveParagraphStyles(activeDoc), [activeDoc])
	const cStyles = useMemo(() => getEffectiveCharacterStyles(activeDoc), [activeDoc])

	const [selectedPStyleId, setSelectedPStyleId] = useState<string>('ps-body')
	const [selectedCStyleId, setSelectedCStyleId] = useState<string | null>(null)
	const [fontSizeDraft, setFontSizeDraft] = useState<string | null>(null)
	const [lineHeightDraft, setLineHeightDraft] = useState<string | null>(null)

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId) ?? null
	const activeStoryId = editingStoryState?.storyId ?? selectedLayer?.storyFrame?.storyId ?? null
	const activeStory = activeStoryId
		? (activeDoc.stories?.find((st) => st.id === activeStoryId) ?? null)
		: null

	const editPStyle = pStyles.find((p) => p.id === selectedPStyleId) ?? pStyles[0] ?? null
	const editCStyle = selectedCStyleId
		? (cStyles.find((c) => c.id === selectedCStyleId) ?? null)
		: null

	useEffect(() => {
		setFontSizeDraft(null)
		setLineHeightDraft(null)
	}, [editPStyle?.id])

	// Determine active paragraph index if user is actively editing inside a story
	const activeParagraphIndex = useMemo(() => {
		if (!editingStoryState || !activeStory) return null
		let cursor = 0
		for (let i = 0; i < activeStory.paragraphs.length; i++) {
			const len = activeStory.paragraphs[i]!.runs.reduce((a, r) => a + r.text.length, 0)
			if (editingStoryState.caretOffset <= cursor + len) return i
			cursor += len + 1
		}
		return Math.max(0, activeStory.paragraphs.length - 1)
	}, [editingStoryState, activeStory])

	const patchPStyle = (patch: Partial<ParagraphStyleDef>, commit = true) => {
		if (!editPStyle) return
		upsertParagraphStyle({ ...editPStyle, ...patch }, commit)
	}

	const patchCStyle = (patch: Partial<CharacterStyleDef>, commit = true) => {
		if (!editCStyle) return
		upsertCharacterStyle({ ...editCStyle, ...patch }, commit)
	}

	const handleNewParagraphStyle = () => {
		const id = makeId('ps')
		const next: ParagraphStyleDef = {
			...(editPStyle ?? pStyles[0]!),
			id,
			name: `Paragraph Style ${pStyles.length + 1}`
		}
		upsertParagraphStyle(next, true)
		setSelectedPStyleId(id)
	}

	const handleNewCharacterStyle = () => {
		const id = makeId('cs')
		const next: CharacterStyleDef = {
			id,
			name: `Char Style ${cStyles.length + 1}`,
			color: '#c4681e',
			fontWeight: 600
		}
		upsertCharacterStyle(next, true)
		setSelectedCStyleId(id)
	}

	return (
		<div className="flex h-full min-h-0 flex-col text-[11px]">
			{/* Quick Editorial Frame Creators */}
			<div className="border-border-subtle grid shrink-0 grid-cols-3 gap-1 border-b px-2 py-1.5">
				<button
					type="button"
					onClick={() => createStoryFrame()}
					title={tr('Create a new threaded Story Text Frame on the active page')}
					className="ds-btn ds-btn-secondary h-6 justify-center gap-1 px-1 text-[10px]"
				>
					<Type className="h-3 w-3 shrink-0" aria-hidden="true" />
					<span className="truncate">{tr('Story')}</span>
				</button>
				<button
					type="button"
					onClick={() => createPictureFrame()}
					title={tr('Create a new non-destructive Picture Frame placeholder')}
					className="ds-btn ds-btn-secondary h-6 justify-center gap-1 px-1 text-[10px]"
				>
					<Frame className="h-3 w-3 shrink-0" aria-hidden="true" />
					<span className="truncate">{tr('Frame')}</span>
				</button>
				<button
					type="button"
					onClick={() => createEditorialTableLayer()}
					title={tr('Create a new native Editorial Table on the active page')}
					className="ds-btn ds-btn-secondary h-6 justify-center gap-1 px-1 text-[10px]"
				>
					<Table2 className="h-3 w-3 shrink-0" aria-hidden="true" />
					<span className="truncate">{tr('Table')}</span>
				</button>
			</div>

			<div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-2 py-2">
				{/* Paragraph Styles List */}
				<div className="space-y-1">
					<div className="flex items-center justify-between">
						<span className="text-ink-muted text-[10px] font-semibold tracking-wider uppercase">
							{tr('Paragraph Styles')}
						</span>
						<button
							type="button"
							onClick={handleNewParagraphStyle}
							title={tr('New Paragraph Style')}
							className="hover:bg-hover text-ink-muted hover:text-ink flex h-5 items-center gap-0.5 rounded px-1 text-[10px]"
						>
							<Plus className="h-3 w-3" aria-hidden="true" />
							<span>{tr('New')}</span>
						</button>
					</div>

					<div className="space-y-0.5">
						{pStyles.map((ps) => {
							const isSelected = editPStyle?.id === ps.id
							const isActiveInStory =
								activeStory && activeStory.paragraphs.some((p) => p.paragraphStyleId === ps.id)
							return (
								<div
									key={ps.id}
									className={`flex items-center justify-between gap-1 rounded px-1.5 py-1 transition-colors ${
										isSelected ? 'bg-accent-soft/80 text-accent-ink' : 'hover:bg-hover/70'
									}`}
								>
									<button
										type="button"
										onClick={() => {
											setSelectedPStyleId(ps.id)
											setSelectedCStyleId(null)
											if (activeStoryId) {
												applyParagraphStyleToStory(activeStoryId, ps.id, activeParagraphIndex)
											}
										}}
										className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
									>
										<span
											style={{ backgroundColor: ps.color }}
											className="border-border-strong/50 h-2.5 w-2.5 shrink-0 rounded-full border"
										/>
										<span className="truncate font-medium">{ps.name}</span>
										{isActiveInStory && (
											<span className="bg-accent h-1.5 w-1.5 shrink-0 rounded-full" />
										)}
									</button>
									<span className="font-mono-num text-ink-faint shrink-0 text-[9.5px]">
										{ps.fontSize}px
									</span>
									{pStyles.length > 1 && (
										<button
											type="button"
											aria-label={`Delete ${ps.name}`}
											onClick={() => deleteParagraphStyle(ps.id)}
											className="text-ink-faint hover:text-danger p-0.5"
										>
											<Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
										</button>
									)}
								</div>
							)
						})}
					</div>
				</div>

				{/* Live Paragraph Style Inspector (cascades document-wide!) */}
				{editPStyle && (
					<div className="bg-well/45 border-border-subtle space-y-2 rounded-md border p-2">
						<div className="flex items-center gap-1.5">
							<input
								type="text"
								aria-label={tr('Paragraph style name')}
								value={editPStyle.name}
								onChange={(e) => patchPStyle({ name: e.target.value }, false)}
								onBlur={(e) => patchPStyle({ name: e.target.value }, true)}
								className="bg-surface border-border-subtle h-6 min-w-0 flex-1 rounded border px-1.5 text-[10.5px] font-medium"
							/>
							<input
								type="color"
								aria-label={tr('Style text color')}
								value={editPStyle.color}
								onChange={(e) => patchPStyle({ color: e.target.value }, true)}
								className="border-border-subtle h-6 w-7 shrink-0 cursor-pointer rounded border p-0.5"
							/>
						</div>

						<div className="grid grid-cols-[1fr_54px_50px] gap-1">
							<select
								aria-label={tr('Style font family')}
								value={editPStyle.fontFamily}
								onChange={(e) => patchPStyle({ fontFamily: e.target.value }, true)}
								className="bg-surface border-border-subtle h-6 min-w-0 rounded border px-1 text-[10px]"
							>
								{EDITORIAL_FONTS.map((f) => (
									<option key={f} value={f}>
										{f}
									</option>
								))}
							</select>
							<input
								type="number"
								aria-label={tr('Style font size')}
								title={tr('Font size (px)')}
								min={8}
								max={240}
								value={fontSizeDraft ?? String(editPStyle.fontSize)}
								onChange={(e) => {
									const raw = e.target.value
									setFontSizeDraft(raw)
									const parsed = Number(raw)
									if (Number.isFinite(parsed) && parsed >= 8 && parsed <= 240) {
										patchPStyle({ fontSize: Math.round(parsed) }, false)
									}
								}}
								onBlur={() => {
									if (fontSizeDraft !== null) {
										const parsed = Number(fontSizeDraft)
										const clamped = Number.isFinite(parsed)
											? Math.max(8, Math.min(240, Math.round(parsed)))
											: editPStyle.fontSize
										patchPStyle({ fontSize: clamped }, true)
										setFontSizeDraft(null)
									}
								}}
								onKeyDown={(e) => {
									if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur()
								}}
								className="bg-surface border-border-subtle font-mono-num h-6 w-full rounded border px-1 text-[10px]"
							/>
							<input
								type="number"
								aria-label={tr('Line height')}
								title={tr('Leading multiplier')}
								min={0.85}
								max={3}
								step="any"
								value={lineHeightDraft ?? String(editPStyle.lineHeight)}
								onChange={(e) => {
									const raw = e.target.value
									setLineHeightDraft(raw)
									const parsed = Number(raw)
									if (Number.isFinite(parsed) && parsed >= 0.85 && parsed <= 3) {
										patchPStyle({ lineHeight: Math.round(parsed * 100) / 100 }, false)
									}
								}}
								onBlur={() => {
									if (lineHeightDraft !== null) {
										const parsed = Number(lineHeightDraft)
										const clamped = Number.isFinite(parsed)
											? Math.max(0.85, Math.min(3, Math.round(parsed * 100) / 100))
											: editPStyle.lineHeight
										patchPStyle({ lineHeight: clamped }, true)
										setLineHeightDraft(null)
									}
								}}
								onKeyDown={(e) => {
									if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur()
								}}
								className="bg-surface border-border-subtle font-mono-num h-6 w-full rounded border px-1 text-[10px]"
							/>
						</div>

						{/* Alignment & List Mode */}
						<div className="flex items-center justify-between gap-1">
							<div className="ds-segmented" role="group" aria-label={tr('Text alignment')}>
								{(
									[
										['left', AlignLeft, 'Left'],
										['center', AlignCenter, 'Center'],
										['right', AlignRight, 'Right'],
										['justify', AlignJustify, 'Justify']
									] as const
								).map(([al, Icon, label]) => (
									<button
										key={al}
										type="button"
										title={label}
										aria-pressed={editPStyle.align === al}
										onClick={() => patchPStyle({ align: al }, true)}
										className="ds-segmented-btn h-5 px-1.5"
									>
										<Icon className="h-3 w-3" aria-hidden="true" />
									</button>
								))}
							</div>

							<div className="ds-segmented" role="group" aria-label={tr('List kind')}>
								<button
									type="button"
									title={tr('No list')}
									aria-pressed={(editPStyle.listKind ?? 'none') === 'none'}
									onClick={() => patchPStyle({ listKind: 'none' }, true)}
									className="ds-segmented-btn h-5 px-1.5 text-[9.5px]"
								>
									—
								</button>
								<button
									type="button"
									title={tr('Bullet list')}
									aria-pressed={editPStyle.listKind === 'bullet'}
									onClick={() => patchPStyle({ listKind: 'bullet' }, true)}
									className="ds-segmented-btn h-5 px-1.5"
								>
									<List className="h-3 w-3" aria-hidden="true" />
								</button>
								<button
									type="button"
									title={tr('Numbered list')}
									aria-pressed={editPStyle.listKind === 'numbered'}
									onClick={() => patchPStyle({ listKind: 'numbered' }, true)}
									className="ds-segmented-btn h-5 px-1.5"
								>
									<ListOrdered className="h-3 w-3" aria-hidden="true" />
								</button>
							</div>
						</div>

						{/* Drop Cap, Space After & First Indent */}
						<div className="grid grid-cols-3 gap-1">
							<label className="space-y-0.5">
								<span className="text-ink-faint block text-[9px]">{tr('Drop Cap')}</span>
								<input
									type="number"
									min={0}
									max={6}
									value={editPStyle.dropCapLines ?? 0}
									onChange={(e) =>
										patchPStyle(
											{
												dropCapLines: Math.max(
													0,
													Math.min(6, Math.round(Number(e.target.value) || 0))
												)
											},
											true
										)
									}
									className="bg-surface border-border-subtle font-mono-num h-5 w-full rounded border px-1 text-[10px]"
								/>
							</label>
							<label className="space-y-0.5">
								<span className="text-ink-faint block text-[9px]">{tr('After px')}</span>
								<input
									type="number"
									min={0}
									max={120}
									value={editPStyle.spaceAfterPx}
									onChange={(e) =>
										patchPStyle(
											{
												spaceAfterPx: Math.max(
													0,
													Math.min(120, Math.round(Number(e.target.value) || 0))
												)
											},
											true
										)
									}
									className="bg-surface border-border-subtle font-mono-num h-5 w-full rounded border px-1 text-[10px]"
								/>
							</label>
							<label className="space-y-0.5">
								<span className="text-ink-faint block text-[9px]">{tr('Indent px')}</span>
								<input
									type="number"
									min={0}
									max={160}
									value={editPStyle.firstLineIndentPx}
									onChange={(e) =>
										patchPStyle(
											{
												firstLineIndentPx: Math.max(
													0,
													Math.min(160, Math.round(Number(e.target.value) || 0))
												)
											},
											true
										)
									}
									className="bg-surface border-border-subtle font-mono-num h-5 w-full rounded border px-1 text-[10px]"
								/>
							</label>
						</div>

						{/* Editorial Switches */}
						<div className="flex flex-wrap gap-1 pt-0.5">
							<button
								type="button"
								aria-pressed={Boolean(editPStyle.italic)}
								onClick={() => patchPStyle({ italic: !editPStyle.italic }, true)}
								className={`rounded border px-1.5 py-0.5 text-[9.5px] ${
									editPStyle.italic
										? 'bg-accent-soft text-accent border-transparent font-medium'
										: 'border-border-subtle text-ink-muted hover:bg-hover'
								}`}
							>
								{tr('Italic')}
							</button>
							<button
								type="button"
								aria-pressed={Boolean(editPStyle.alignToBaselineGrid)}
								onClick={() =>
									patchPStyle({ alignToBaselineGrid: !editPStyle.alignToBaselineGrid }, true)
								}
								className={`rounded border px-1.5 py-0.5 text-[9.5px] ${
									editPStyle.alignToBaselineGrid
										? 'bg-accent-soft text-accent border-transparent font-medium'
										: 'border-border-subtle text-ink-muted hover:bg-hover'
								}`}
							>
								{tr('Baseline')}
							</button>
							<button
								type="button"
								aria-pressed={Boolean(editPStyle.hyphenate)}
								onClick={() => patchPStyle({ hyphenate: !editPStyle.hyphenate }, true)}
								className={`rounded border px-1.5 py-0.5 text-[9.5px] ${
									editPStyle.hyphenate
										? 'bg-accent-soft text-accent border-transparent font-medium'
										: 'border-border-subtle text-ink-muted hover:bg-hover'
								}`}
							>
								{tr('Hyphenate')}
							</button>
							<button
								type="button"
								aria-pressed={Boolean(editPStyle.opticalMarginAlignment)}
								onClick={() =>
									patchPStyle({ opticalMarginAlignment: !editPStyle.opticalMarginAlignment }, true)
								}
								className={`rounded border px-1.5 py-0.5 text-[9.5px] ${
									editPStyle.opticalMarginAlignment
										? 'bg-accent-soft text-accent border-transparent font-medium'
										: 'border-border-subtle text-ink-muted hover:bg-hover'
								}`}
							>
								{tr('Optical')}
							</button>
						</div>
					</div>
				)}

				{/* Character Styles */}
				<div className="border-border-subtle space-y-1.5 border-t pt-2">
					<div className="flex items-center justify-between">
						<span className="text-ink-muted text-[10px] font-semibold tracking-wider uppercase">
							{tr('Character Styles')}
						</span>
						<div className="flex items-center gap-1">
							{activeStoryId && (
								<button
									type="button"
									onClick={() =>
										applyCharacterStyleToStory(
											activeStoryId,
											undefined,
											editingStoryState
												? {
														start: editingStoryState.anchorOffset,
														end: editingStoryState.caretOffset
													}
												: null
										)
									}
									className="text-ink-faint hover:text-ink rounded px-1 text-[9.5px]"
								>
									{tr('Clear')}
								</button>
							)}
							<button
								type="button"
								onClick={handleNewCharacterStyle}
								className="hover:bg-hover text-ink-muted hover:text-ink flex h-5 items-center gap-0.5 rounded px-1 text-[10px]"
							>
								<Plus className="h-3 w-3" aria-hidden="true" />
								<span>{tr('New')}</span>
							</button>
						</div>
					</div>

					<div className="flex flex-wrap gap-1">
						{cStyles.map((cs) => {
							const isSel = editCStyle?.id === cs.id
							return (
								<button
									key={cs.id}
									type="button"
									onClick={() => {
										setSelectedCStyleId(cs.id)
										if (activeStoryId) {
											applyCharacterStyleToStory(
												activeStoryId,
												cs.id,
												editingStoryState
													? {
															start: editingStoryState.anchorOffset,
															end: editingStoryState.caretOffset
														}
													: null
											)
										}
									}}
									className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] transition-colors ${
										isSel
											? 'bg-accent-soft text-accent border-transparent font-medium'
											: 'border-border-subtle bg-panel hover:bg-hover'
									}`}
								>
									{cs.color && (
										<span style={{ backgroundColor: cs.color }} className="h-2 w-2 rounded-full" />
									)}
									<span>{cs.name}</span>
								</button>
							)
						})}
					</div>

					{editCStyle && (
						<div className="bg-well/45 border-border-subtle flex items-center gap-1.5 rounded border p-1.5">
							<input
								type="text"
								aria-label={tr('Character style name')}
								value={editCStyle.name}
								onChange={(e) => patchCStyle({ name: e.target.value }, false)}
								onBlur={(e) => patchCStyle({ name: e.target.value }, true)}
								className="bg-surface border-border-subtle h-5 min-w-0 flex-1 rounded border px-1 text-[10px]"
							/>
							<input
								type="color"
								aria-label={tr('Character style color')}
								value={editCStyle.color ?? '#c4681e'}
								onChange={(e) => patchCStyle({ color: e.target.value }, true)}
								className="border-border-subtle h-5 w-6 shrink-0 cursor-pointer rounded border p-0.5"
							/>
							<button
								type="button"
								aria-pressed={Boolean(editCStyle.italic)}
								onClick={() => patchCStyle({ italic: !editCStyle.italic }, true)}
								className={`rounded border px-1.5 py-0.5 text-[9.5px] ${
									editCStyle.italic
										? 'bg-accent-soft text-accent border-transparent font-medium'
										: 'border-border-subtle text-ink-muted'
								}`}
							>
								I
							</button>
							<button
								type="button"
								aria-pressed={Boolean(editCStyle.smallCaps)}
								onClick={() => patchCStyle({ smallCaps: !editCStyle.smallCaps }, true)}
								className={`rounded border px-1.5 py-0.5 text-[9.5px] ${
									editCStyle.smallCaps
										? 'bg-accent-soft text-accent border-transparent font-medium'
										: 'border-border-subtle text-ink-muted'
								}`}
							>
								{tr('SC')}
							</button>
							<button
								type="button"
								aria-label={`Delete ${editCStyle.name}`}
								onClick={() => {
									deleteCharacterStyle(editCStyle.id)
									setSelectedCStyleId(null)
								}}
								className="text-ink-faint hover:text-danger p-0.5"
							>
								<Trash2 className="h-3 w-3" aria-hidden="true" />
							</button>
						</div>
					)}
				</div>
			</div>
		</div>
	)
}
