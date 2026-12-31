import { ArrowRight, Plus, RefreshCw, Sparkles, Trash2, Upload, X } from 'lucide-react'
import { type DragEvent, useEffect, useState } from 'react'
import { DOMAIN_PROFILES } from '../../../lib/domainProfiles'
import { expandRampTo5HueShifted, normalizeHex } from '../../../lib/oklabPalette'
import { WORLD_CATALOG } from '../../../lib/spriteCatalog'
import { worldImageKey } from '../../../lib/spriteWorldPersistence'
import type { PaletteRamp, StyleBible } from '../../../lib/types'
import { useSpriteWorldStore } from '../../../store/spriteWorldStore'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { filesToImageDataUrls, pickImageDataUrls } from './pickImageFiles'
import { useTr } from '../../../lib/i18n'

const DIRECTION_STARTERS = [
	{
		label: 'Warm Pastoral',
		text: 'Warm pastoral 16x16 top-down RPG art with sunlit wood, mossy stone, copper lanterns, and readable storybook silhouettes.'
	},
	{
		label: 'Golden Autumn',
		text: 'Cozy autumn village pixel art with amber foliage, terracotta roofs, weathered timber, and crisp hue-shifted shading.'
	},
	{
		label: 'Dungeon Torchlight',
		text: 'Atmospheric 16-bit dungeon tiles & heroes with cool slate shadows, warm torch bounce, and bold high-contrast silhouettes.'
	},
	{
		label: 'Tactical 2:1 Iso',
		text: 'Crisp 2:1 dimetric isometric tactics sprites with clean architectural planes, top-left daylight, and distinct elevation steps.'
	}
] as const

const PERSPECTIVE_PRESETS = [
	{
		id: 'topdown',
		label: '3/4 Top-Down',
		rule: 'Strict 3/4 top-down orthographic pixel RPG view (consistent 45-degree front-top projection).'
	},
	{
		id: 'iso',
		label: '2:1 Isometric',
		rule: 'Strict 2:1 pixel-art dimetric projection (exact 2px across, 1px up staircase lines; zero vanishing points).'
	},
	{
		id: 'side',
		label: 'Side-Scroller',
		rule: 'Flat 2D side-view platformer perspective with crisp silhouette clarity and zero foreshortening.'
	}
] as const

const LIGHT_PRESETS = [
	{
		id: 'topleft',
		label: 'Top-Left Sun',
		rule: 'Soft top-left daylight key with warm sunlit highlights and cool ambient shadow fill.'
	},
	{
		id: 'overhead',
		label: 'Overhead Soft',
		rule: 'Diffused overhead zenith lighting with clean top highlights and subtle contact grounding.'
	},
	{
		id: 'warmrim',
		label: 'Warm Rim',
		rule: 'Cool twilight ambient with warm copper-amber lantern rim highlights along upper edges.'
	}
] as const

export function SpriteStyleBibleView() {
	const tr = useTr()
	const worldLore = useSpriteWorldStore((s) => s.worldLore)
	const moodboardAfterHeroes = useSpriteWorldStore((s) => s.moodboardAfterHeroes)
	const setWorldLore = useSpriteWorldStore((s) => s.setWorldLore)
	const setMoodboardAfterHeroes = useSpriteWorldStore((s) => s.setMoodboardAfterHeroes)
	const setActiveTab = useSpriteWorldStore((s) => s.setActiveTab)
	const reprocessAllReady = useSpriteWorldStore((s) => s.reprocessAllReady)
	const readyCount = useSpriteWorldStore(
		(s) =>
			WORLD_CATALOG.filter((it) =>
				it.subSpecs.length > 0
					? it.subSpecs.some((sub) => Boolean(s.images[worldImageKey('raw', it.id, sub.subId)]))
					: Boolean(s.images[worldImageKey('raw', it.id)])
			).length
	)

	const doc = useStudioStore((s) => getActiveDocument(s))
	const updateDocumentStyleBible = useStudioStore((s) => s.updateDocumentStyleBible)
	const expandDocumentStyleBibleRamps = useStudioStore((s) => s.expandDocumentStyleBibleRamps)
	const analyzeDocumentStyleBible = useStudioStore((s) => s.analyzeDocumentStyleBible)
	const addReference = useStudioStore((s) => s.addReference)
	const removeReference = useStudioStore((s) => s.removeReference)
	const toggleReference = useStudioStore((s) => s.toggleReference)
	const setBrush = useStudioStore((s) => s.setBrush)
	const showToast = useStudioStore((s) => s.showToast)
	const busyJob = useStudioStore((s) => s.busyJob)

	const bible = doc.styleBible ?? DOMAIN_PROFILES['pixel-16-cozy']?.defaultStyleBible
	const [loreNotes, setLoreNotes] = useState('')
	const [newRampName, setNewRampName] = useState('')
	const [newRampHex, setNewRampHex] = useState('#c4681e')
	const [dragOver, setDragOver] = useState(false)

	const addPickedRefs = (items: Array<{ name: string; dataUrl: string }>) => {
		if (items.length === 0) return
		for (const item of items) {
			addReference({
				label: item.name,
				role: 'style',
				dataUrl: item.dataUrl,
				enabled: true
			})
		}
		showToast(
			items.length === 1
				? `Added "${items[0]!.name}" to Moodboard`
				: `Added ${items.length} moodboard references`,
			'success'
		)
	}

	const handleBrowseRefs = async () => {
		try {
			const items = await pickImageDataUrls({ multiple: true, limit: 8 })
			addPickedRefs(items)
		} catch (err) {
			showToast(err instanceof Error ? err.message : 'Could not load reference images', 'error')
		}
	}

	const handleDropRefs = async (e: DragEvent<HTMLElement>) => {
		e.preventDefault()
		e.stopPropagation()
		setDragOver(false)
		const files = e.dataTransfer.files
		if (!files || files.length === 0) return
		try {
			const items = await filesToImageDataUrls(files, 8)
			addPickedRefs(items)
		} catch (err) {
			showToast(err instanceof Error ? err.message : 'Could not load dropped images', 'error')
		}
	}

	// Support pasting clipboard images directly into Moodboard References (Ctrl+V, capture phase so StudioRoot never double-pastes)
	useEffect(() => {
		const onPaste = (e: ClipboardEvent) => {
			const files = e.clipboardData?.files
			if (!files || files.length === 0) return
			const hasImg = Array.from(files).some((f) => f.type.startsWith('image/'))
			if (!hasImg) return
			e.preventDefault()
			e.stopImmediatePropagation()
			void filesToImageDataUrls(files, 8).then(addPickedRefs)
		}
		window.addEventListener('paste', onPaste, true)
		return () => window.removeEventListener('paste', onPaste, true)
	}, [])

	const handleAddRamp = () => {
		if (!bible) return
		const hex = normalizeHex(newRampHex)
		if (!hex) return
		const nextRamp: PaletteRamp = {
			name: newRampName.trim() || `ramp-${bible.paletteRamps.length + 1}`,
			colors: expandRampTo5HueShifted([hex])
		}
		updateDocumentStyleBible({ paletteRamps: [...bible.paletteRamps, nextRamp] }, true)
		setNewRampName('')
	}

	const handleRemoveRamp = (idx: number) => {
		if (!bible) return
		updateDocumentStyleBible({ paletteRamps: bible.paletteRamps.filter((_, i) => i !== idx) }, true)
	}

	const handleSwatchColorChange = (rampIdx: number, swatchIdx: number, hex: string) => {
		if (!bible) return
		const norm = normalizeHex(hex)
		if (!norm) return
		const nextRamps = bible.paletteRamps.map((r, i) =>
			i === rampIdx ? { ...r, colors: r.colors.map((c, j) => (j === swatchIdx ? norm : c)) } : r
		)
		updateDocumentStyleBible({ paletteRamps: nextRamps }, false)
	}

	const activePerspectiveId =
		PERSPECTIVE_PRESETS.find((p) =>
			bible?.perspectiveRule
				.toLowerCase()
				.includes(p.id === 'iso' ? '2:1' : p.id === 'side' ? 'side' : '3/4')
		)?.id ?? 'topdown'

	const activeLightId =
		LIGHT_PRESETS.find((l) =>
			bible?.lightDirection
				.toLowerCase()
				.includes(l.id === 'overhead' ? 'overhead' : l.id === 'warmrim' ? 'rim' : 'top-left')
		)?.id ?? 'topleft'

	return (
		<div className="flex-1 overflow-y-auto px-6 py-5">
			<div className="mx-auto grid max-w-[1260px] grid-cols-1 gap-5 lg:grid-cols-12">
				{/* Left column (7 cols): Hero World Direction + Visual Rules + Moodboard */}
				<div className="flex min-w-0 flex-col gap-4 lg:col-span-7">
					{/* Hero Art Direction Card */}
					<section className="bg-panel border-border-subtle flex flex-col gap-3.5 rounded-xl border p-4">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<h2 className="text-ink text-[13px] font-semibold tracking-tight">
								{tr('World & Art Direction')}
							</h2>
							<div
								role="group"
								aria-label={tr('Moodboard after heroes policy')}
								className="ds-segmented"
							>
								{(
									[
										{ id: 'non_conflicting', label: 'Non-conflicting' },
										{ id: 'none', label: 'Heroes Only' },
										{ id: 'all', label: 'Always' }
									] as const
								).map((opt) => (
									<button
										key={opt.id}
										type="button"
										aria-pressed={moodboardAfterHeroes === opt.id}
										title={tr('When moodboard images are attached after Hero Anchors are approved')}
										onClick={() => setMoodboardAfterHeroes(opt.id)}
										className="ds-segmented-btn h-6 px-2 text-[10.5px]"
									>
										{opt.label}
									</button>
								))}
							</div>
						</div>

						{bible && (
							<>
								{/* Inviting Prompt Composer Box */}
								<div className="bg-surface border-border-strong focus-within:border-border-strong overflow-hidden rounded-lg border transition-colors">
									<textarea
										id="sf-bible-summary"
										name="sf-bible-summary"
										rows={4}
										value={bible.summary}
										onChange={(e) => updateDocumentStyleBible({ summary: e.target.value }, false)}
										placeholder={tr(
											"Describe your game world's visual voice — materials, era, mood, silhouette readability…"
										)}
										className="text-ink placeholder:text-ink-faint block w-full resize-none bg-transparent px-3.5 pt-3 pb-2 text-[13px] leading-relaxed focus:outline-none"
									/>
									<div className="border-border-subtle/70 bg-well/40 flex flex-wrap items-center gap-1.5 border-t px-3 py-2">
										<span className="text-ink-faint mr-1 text-[10px] font-medium uppercase">
											{tr('Starters')}
										</span>
										{DIRECTION_STARTERS.map((st) => (
											<button
												key={st.label}
												type="button"
												onClick={() => updateDocumentStyleBible({ summary: st.text }, true)}
												className="bg-panel border-border-subtle text-ink-muted hover:bg-hover hover:text-ink rounded-full border px-2.5 py-0.5 text-[10.5px] transition-colors"
											>
												{st.label}
											</button>
										))}
									</div>
								</div>

								{/* World Lore / Theme Override */}
								<div className="flex flex-col gap-1">
									<label
										htmlFor="sf-world-lore"
										className="text-ink-muted text-[10.5px] font-medium uppercase"
									>
										{tr('World Lore / Theme (Sunmill Biome)')}
									</label>
									<input
										id="sf-world-lore"
										name="worldLore"
										type="text"
										value={worldLore}
										onChange={(e) => setWorldLore(e.target.value)}
										placeholder={tr(
											'e.g. Sunlit Provençal hilltop village, copper lanterns, lavender hedges, terracotta roofs…'
										)}
										className="bg-surface border-border-subtle text-ink placeholder:text-ink-faint focus:border-border-strong h-8 rounded-lg border px-3 text-[12px] outline-none"
									/>
								</div>

								{/* Crisp Rule Pickers (Zero Clipped Text, Zero Overflow) */}
								<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
									{/* Perspective */}
									<div className="flex min-w-0 flex-col gap-1.5">
										<span className="text-ink-faint text-[10px] font-semibold tracking-wide uppercase">
											{tr('Perspective')}
										</span>
										<div className="flex flex-wrap gap-1">
											{PERSPECTIVE_PRESETS.map((p) => (
												<button
													key={p.id}
													type="button"
													aria-pressed={activePerspectiveId === p.id}
													onClick={() =>
														updateDocumentStyleBible({ perspectiveRule: p.rule }, true)
													}
													className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
														activePerspectiveId === p.id
															? 'bg-accent-soft text-accent-ink border-transparent'
															: 'bg-surface border-border-subtle text-ink-muted hover:text-ink'
													}`}
												>
													{p.label}
												</button>
											))}
										</div>
									</div>

									{/* Lighting */}
									<div className="flex min-w-0 flex-col gap-1.5">
										<span className="text-ink-faint text-[10px] font-semibold tracking-wide uppercase">
											{tr('Light Key')}
										</span>
										<div className="flex flex-wrap gap-1">
											{LIGHT_PRESETS.map((l) => (
												<button
													key={l.id}
													type="button"
													aria-pressed={activeLightId === l.id}
													onClick={() => updateDocumentStyleBible({ lightDirection: l.rule }, true)}
													className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
														activeLightId === l.id
															? 'bg-accent-soft text-accent-ink border-transparent'
															: 'bg-surface border-border-subtle text-ink-muted hover:text-ink'
													}`}
												>
													{l.label}
												</button>
											))}
										</div>
									</div>

									{/* Outline Policy + Safe Hex Input */}
									<div className="flex min-w-0 flex-col gap-1.5">
										<span className="text-ink-faint text-[10px] font-semibold tracking-wide uppercase">
											{tr('Outline Ink')}
										</span>
										<div className="flex min-w-0 items-center gap-1.5">
											<select
												id="sf-bible-outline-style"
												name="sf-bible-outline-style"
												value={bible.outlineStyle}
												onChange={(e) =>
													updateDocumentStyleBible(
														{ outlineStyle: e.target.value as StyleBible['outlineStyle'] },
														true
													)
												}
												className="bg-surface border-border-subtle text-ink h-7 min-w-0 flex-1 rounded-md border px-2 text-[11px]"
											>
												<option value="tinted_dark">{tr('Tinted Dark')}</option>
												<option value="pure_black">{tr('Pure Black')}</option>
												<option value="none">{tr('Lineless')}</option>
											</select>
											<input
												id="sf-bible-outline-color"
												name="sf-bible-outline-color"
												type="color"
												value={bible.outlineColor || '#1e191c'}
												onChange={(e) =>
													updateDocumentStyleBible({ outlineColor: e.target.value }, false)
												}
												title={tr('Outline ink color')}
												className="border-border-subtle h-7 w-7 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5"
											/>
											<input
												id="sf-bible-outline-hex"
												name="sf-bible-outline-hex"
												type="text"
												value={bible.outlineColor}
												onChange={(e) =>
													updateDocumentStyleBible({ outlineColor: e.target.value }, false)
												}
												aria-label={tr('Outline hex color')}
												className="bg-surface border-border-subtle text-ink font-mono-num h-7 w-[74px] shrink-0 rounded-md border px-1.5 text-[11px]"
											/>
										</div>
									</div>
								</div>
							</>
						)}
					</section>

					{/* Moodboard References & Vision Style Extractor (Unified, Zero Duplicate Buttons) */}
					<section
						onDragOver={(e) => {
							e.preventDefault()
							setDragOver(true)
						}}
						onDragLeave={() => setDragOver(false)}
						onDrop={(e) => void handleDropRefs(e)}
						className={`bg-panel flex flex-col gap-3 rounded-xl border p-4 transition-colors ${
							dragOver ? 'border-accent bg-accent-soft/20' : 'border-border-subtle'
						}`}
					>
						<div className="flex items-center justify-between gap-2">
							<h2 className="text-ink text-[13px] font-semibold tracking-tight">
								{tr('Moodboard References')}
								<span className="text-ink-faint font-mono-num ml-1.5 text-[11px] font-normal">
									({doc.references.filter((r) => r.enabled).length} {tr('active)')}
								</span>
							</h2>
						</div>

						{doc.references.length > 0 ? (
							<div className="grid grid-cols-5 gap-2 sm:grid-cols-6">
								{doc.references.map((slot) => (
									<div
										key={slot.id}
										className={`group relative overflow-hidden rounded-lg border transition-opacity ${
											slot.enabled
												? 'border-border-strong opacity-100'
												: 'border-border-subtle opacity-45'
										}`}
									>
										<button
											type="button"
											onClick={() => toggleReference(slot.id)}
											title={`${slot.label} — click to toggle`}
											className="bg-well block aspect-square w-full"
										>
											<img
												src={slot.dataUrl}
												alt={slot.label}
												className="h-full w-full object-cover"
											/>
										</button>
										<button
											type="button"
											onClick={() => removeReference(slot.id)}
											title={tr('Remove reference')}
											className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded bg-black/70 text-white opacity-0 transition-opacity group-hover:opacity-100"
										>
											<X className="h-3 w-3" aria-hidden="true" />
										</button>
									</div>
								))}
								<button
									type="button"
									onClick={() => void handleBrowseRefs()}
									title={tr('Add more moodboard images')}
									className="border-border-strong bg-surface/60 text-ink-muted hover:bg-hover hover:text-ink flex aspect-square items-center justify-center rounded-lg border border-dashed transition-colors"
								>
									<Plus className="h-4 w-4" aria-hidden="true" />
								</button>
							</div>
						) : (
							<button
								type="button"
								onClick={() => void handleBrowseRefs()}
								className="border-border-strong bg-surface/55 text-ink-muted hover:bg-surface hover:text-ink flex w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed py-6 text-[12px] transition-colors"
							>
								<Upload className="text-accent h-4 w-4" aria-hidden="true" />
								<span className="font-medium">
									{tr('Drop, paste, or click to add reference art')}
								</span>
							</button>
						)}

						{/* Inviting Style Extraction Bar */}
						<div className="bg-surface border-border-subtle focus-within:border-border-strong flex items-center gap-2 rounded-lg border p-1.5 transition-colors">
							<input
								id="sf-lore-notes"
								name="sf-lore-notes"
								type="text"
								value={loreNotes}
								onChange={(e) => setLoreNotes(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === 'Enter' && !busyJob) {
										void analyzeDocumentStyleBible(loreNotes)
									}
								}}
								placeholder={tr('Optional world notes to steer palette & rule extraction…')}
								className="text-ink placeholder:text-ink-faint h-7 min-w-0 flex-1 bg-transparent px-2 text-[12px] focus:outline-none"
							/>
							<button
								type="button"
								disabled={Boolean(busyJob)}
								onClick={() => void analyzeDocumentStyleBible(loreNotes)}
								title={tr('Extract palette ramps and pixel rules from moodboard references')}
								className="ds-btn ds-btn-primary h-7 shrink-0 px-3 text-[11px] disabled:opacity-45"
							>
								<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
								<span>{tr('Extract Style')}</span>
							</button>
						</div>
					</section>
				</div>

				{/* Right column (5 cols): 5-Tone Hue-Shifted OKLab Palette Ramps */}
				<section className="bg-panel border-border-subtle flex min-w-0 flex-col rounded-xl border p-4 lg:col-span-5">
					<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
						<h2 className="text-ink text-[13px] font-semibold tracking-tight">
							{tr('OKLab Palette')}
							<span className="text-ink-faint font-mono-num ml-1.5 text-[11px] font-normal">
								{bible?.paletteRamps.length ?? 0} {tr('ramps')}
							</span>
						</h2>
						<div className="flex items-center gap-1.5">
							<button
								type="button"
								onClick={() => expandDocumentStyleBibleRamps()}
								title={tr('Normalize all ramps to 5 hue-shifted OKLab tones')}
								className="ds-btn ds-btn-ghost h-6 px-2 text-[11px]"
							>
								{tr('5-Tone Shift')}
							</button>
							<button
								type="button"
								disabled={readyCount === 0}
								onClick={() => void reprocessAllReady()}
								title={tr('Re-quantize all generated sprites to this palette ($0)')}
								className="ds-btn ds-btn-primary h-6 px-2.5 text-[11px] disabled:opacity-45"
							>
								<RefreshCw className="h-3 w-3" aria-hidden="true" />
								<span>{tr('Apply ($0)')}</span>
							</button>
						</div>
					</div>

					{/* Joined 5-Tone Gradient Ramp Strips */}
					<div className="flex flex-1 flex-col gap-1.5">
						{(bible?.paletteRamps ?? []).map((ramp, rIdx) => (
							<div
								key={`${ramp.name}-${rIdx}`}
								className="group hover:bg-hover/40 flex items-center gap-2 rounded-md px-1 py-0.5"
							>
								<span
									title={ramp.name}
									className="text-ink-muted w-24 shrink-0 truncate text-[11px] font-medium"
								>
									{ramp.name}
								</span>
								<div className="border-border-subtle/80 grid flex-1 grid-cols-5 overflow-hidden rounded-md border">
									{ramp.colors.map((hex, sIdx) => (
										<input
											key={`${rIdx}-${sIdx}`}
											id={`sf-ramp-${rIdx}-${sIdx}`}
											name={`sf-ramp-${rIdx}-${sIdx}`}
											type="color"
											value={hex}
											onChange={(e) => handleSwatchColorChange(rIdx, sIdx, e.target.value)}
											onContextMenu={(e) => {
												e.preventDefault()
												setBrush({ color: hex })
												showToast(`Brush color ${hex}`, 'info')
											}}
											title={`${ramp.name} #${sIdx + 1}: ${hex} (click to edit · right-click to pick)`}
											className="h-6 w-full cursor-pointer border-0 bg-transparent p-0"
										/>
									))}
								</div>
								<button
									type="button"
									onClick={() => handleRemoveRamp(rIdx)}
									title={tr('Remove ramp')}
									className="text-ink-faint hover:text-danger rounded p-1 opacity-0 transition-opacity group-hover:opacity-100"
								>
									<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
								</button>
							</div>
						))}
					</div>

					{/* Add Ramp + Continue CTA */}
					<div className="border-border-subtle mt-3 flex flex-col gap-2.5 border-t pt-3">
						<div className="flex items-center gap-2">
							<input
								id="sf-new-ramp-color"
								name="sf-new-ramp-color"
								type="color"
								value={newRampHex}
								onChange={(e) => setNewRampHex(e.target.value)}
								title={tr('Seed midtone color')}
								className="border-border-subtle h-7 w-7 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5"
							/>
							<input
								id="sf-new-ramp-name"
								name="sf-new-ramp-name"
								type="text"
								value={newRampName}
								onChange={(e) => setNewRampName(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === 'Enter') handleAddRamp()
								}}
								placeholder={tr('Add ramp (e.g. moss, copper)…')}
								className="bg-surface border-border-subtle text-ink h-7 min-w-0 flex-1 rounded-md border px-2.5 text-[11.5px]"
							/>
							<button
								type="button"
								onClick={handleAddRamp}
								className="ds-btn ds-btn-ghost h-7 shrink-0 px-2.5 text-[11px]"
							>
								<Plus className="h-3.5 w-3.5" aria-hidden="true" />
								<span>{tr('Add')}</span>
							</button>
						</div>

						<button
							type="button"
							onClick={() => setActiveTab('heroes')}
							className="ds-btn ds-btn-primary h-8 w-full justify-center text-[12px]"
						>
							<span>{tr('Next: Hero Anchors')}</span>
							<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					</div>
				</section>
			</div>
		</div>
	)
}
