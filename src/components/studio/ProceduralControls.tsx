// Shared Procedural Vector Controls (blob-creator)
// ------------------------------------------------
// Description: Reusable dynamic parameter inspector for any of the 21 blob-creator generators,
// shared across ProceduralStudioDialog, PatternDialog, LayerInspectorTab, and FloatingOpCard.

import { Dices, Sparkles } from 'lucide-react'
import { useMemo } from 'react'
import {
	ATELIER_PROCEDURAL_PALETTES,
	buildBrandKitPalette,
	createDefaultProceduralSpec,
	generateHarmonyPalette,
	getProceduralGenerator,
	listAllProceduralPalettes,
	listProceduralGenerators,
	makeRandomSeed,
	PROCEDURAL_CATEGORY_LABELS,
	PROCEDURAL_CATEGORY_ORDER,
	resolveProceduralPalette,
	type HarmonyMode
} from '../../lib/proceduralSvg'
import type { BrandKit, ProceduralSvgSpec } from '../../lib/types'
import { StudioSlider } from './StudioSlider'
import { useTr } from '../../lib/i18n'

const HARMONY_MODES: readonly HarmonyMode[] = ['analogous', 'complementary', 'split', 'triadic']

export interface ProceduralControlsProps {
	spec: ProceduralSvgSpec
	brandKit?: BrandKit
	compact?: boolean
	showGeneratorSelect?: boolean
	onChange: (patch: Partial<ProceduralSvgSpec>, commit?: boolean) => void
}

export function ProceduralControls({
	spec,
	brandKit,
	compact = false,
	showGeneratorSelect = false,
	onChange
}: ProceduralControlsProps) {
	const tr = useTr()
	const generator = useMemo(() => getProceduralGenerator(spec.generatorId), [spec.generatorId])
	const allGenerators = useMemo(() => listProceduralGenerators(), [])
	const allPalettes = useMemo(() => listAllProceduralPalettes(), [])
	const brandPalette = useMemo(() => buildBrandKitPalette(brandKit), [brandKit])
	const activePalette = useMemo(() => resolveProceduralPalette(spec, brandKit), [spec, brandKit])

	const mergedParams = useMemo(
		() => ({ ...generator.defaults, ...spec.params }) as Record<string, unknown>,
		[generator, spec.params]
	)

	const visibleControls = useMemo(
		() =>
			generator.controls.filter((ctrl) => {
				if (!ctrl.when) return true
				try {
					return Boolean(ctrl.when(mergedParams as never))
				} catch {
					return true
				}
			}),
		[generator, mergedParams]
	)

	const atelierIds = useMemo(() => new Set(ATELIER_PROCEDURAL_PALETTES.map((p) => p.id)), [])
	const curatedExtraPalettes = useMemo(
		() => allPalettes.filter((p) => !atelierIds.has(p.id)),
		[allPalettes, atelierIds]
	)

	const handleGeneratorChange = (nextId: string) => {
		const fresh = createDefaultProceduralSpec(nextId, {
			seed: makeRandomSeed(nextId),
			paletteId: spec.paletteId,
			brandKit,
			transparentBg: spec.polish.transparentBg,
			tileable: spec.tileable
		})
		onChange(
			{
				generatorId: fresh.generatorId,
				seed: fresh.seed,
				params: fresh.params,
				tileable: fresh.tileable,
				outputMode: 'color',
				polish: { ...spec.polish, transparentBg: fresh.polish.transparentBg }
			},
			true
		)
	}

	const handleParamChange = (key: string, value: unknown, commit = false) => {
		onChange(
			{
				params: { ...mergedParams, [key]: value }
			},
			commit
		)
	}

	const handlePaletteSelect = (paletteId: string) => {
		onChange({ paletteId, customPalette: undefined }, true)
	}

	const handleRandomHarmony = () => {
		const mode = HARMONY_MODES[Math.floor(Math.random() * HARMONY_MODES.length)] ?? 'analogous'
		const theme = activePalette.theme === 'dark' ? 'dark' : 'light'
		const custom = generateHarmonyPalette(makeRandomSeed('harm'), mode, theme)
		onChange({ paletteId: `harmony-${mode}`, customPalette: custom }, true)
	}

	const handleSwatchColorChange = (idx: number, hex: string) => {
		const nextColors = [...activePalette.colors]
		nextColors[idx] = hex
		onChange(
			{
				paletteId: 'custom',
				customPalette: {
					name: 'Custom Atelier',
					background: activePalette.background,
					colors: nextColors
				}
			},
			true
		)
	}

	const handleApplyPreset = (presetIdx: number) => {
		const preset = generator.presets[presetIdx]
		if (!preset) return
		onChange(
			{
				seed: preset.seed,
				params: { ...generator.defaults, ...preset.params },
				polish: {
					...spec.polish,
					...(preset.polish?.grain !== undefined ? { grain: preset.polish.grain } : {}),
					...(preset.polish?.shadow !== undefined ? { shadow: preset.polish.shadow } : {}),
					...(preset.polish?.transparentBg !== undefined
						? { transparentBg: preset.polish.transparentBg }
						: {})
				}
			},
			true
		)
	}

	return (
		<div className={compact ? 'space-y-2 text-[11px]' : 'space-y-3 text-xs'}>
			{showGeneratorSelect && (
				<div className="flex items-center gap-2">
					<span className="text-ink-muted w-16 shrink-0 font-medium">{tr('Shape')}</span>
					<select
						aria-label={tr('Procedural generator')}
						value={spec.generatorId}
						onChange={(e) => handleGeneratorChange(e.target.value)}
						className="h-7 min-w-0 flex-1 px-2 text-[11px]"
					>
						{PROCEDURAL_CATEGORY_ORDER.map((cat) => {
							const list = allGenerators.filter((g) => g.category === cat)
							if (list.length === 0) return null
							return (
								<optgroup key={cat} label={PROCEDURAL_CATEGORY_LABELS[cat]}>
									{list.map((g) => (
										<option key={g.id} value={g.id}>
											{g.name}
										</option>
									))}
								</optgroup>
							)
						})}
					</select>
				</div>
			)}

			{/* Seed & Randomize */}
			<div className="flex items-center gap-1.5">
				<span className="text-ink-muted w-16 shrink-0 font-medium">{tr('Seed')}</span>
				<input
					type="text"
					aria-label={tr('Procedural seed')}
					value={spec.seed}
					onChange={(e) => onChange({ seed: e.target.value }, false)}
					onBlur={() => onChange({ seed: spec.seed || makeRandomSeed(generator.id) }, true)}
					className="bg-surface border-border-subtle focus:border-border-strong h-7 min-w-0 flex-1 rounded border px-2 font-mono text-[11px] outline-none"
				/>
				<button
					type="button"
					title={tr('Randomize seed')}
					onClick={() => onChange({ seed: makeRandomSeed(generator.id) }, true)}
					className="bg-surface border-border-subtle hover:bg-hover flex h-7 items-center gap-1 rounded border px-2 text-[11px] font-medium"
				>
					<Dices className="text-accent h-3.5 w-3.5" aria-hidden="true" />
					{!compact && <span>{tr('Shuffle')}</span>}
				</button>
			</div>

			{/* Generator Presets */}
			{generator.presets.length > 0 && (
				<div className="space-y-1">
					<span className="text-ink-muted block text-[10px] font-semibold tracking-wider uppercase">
						{tr('Presets')}
					</span>
					<div className="flex flex-wrap gap-1">
						{generator.presets.slice(0, compact ? 4 : 8).map((preset, idx) => (
							<button
								key={preset.id}
								type="button"
								onClick={() => handleApplyPreset(idx)}
								className="bg-surface border-border-subtle hover:bg-hover hover:border-border-strong rounded border px-2 py-0.5 text-[10.5px] transition-colors"
							>
								{preset.name}
							</button>
						))}
					</div>
				</div>
			)}

			{/* Palette Selector + Live Editable Swatches */}
			<div className="space-y-1.5">
				<div className="flex items-center gap-1.5">
					<span className="text-ink-muted w-16 shrink-0 font-medium">{tr('Palette')}</span>
					<select
						aria-label={tr('Procedural color palette')}
						value={spec.customPalette ? '__custom__' : spec.paletteId}
						onChange={(e) => {
							if (e.target.value !== '__custom__') handlePaletteSelect(e.target.value)
						}}
						className="h-7 min-w-0 flex-1 px-2 text-[11px]"
					>
						{spec.customPalette && (
							<option value="__custom__">{spec.customPalette.name || tr('Custom Harmony')}</option>
						)}
						{brandPalette && <option value="brand-kit">{tr('Document Brand Kit')}</option>}
						<optgroup label={tr('Atelier (Warm)')}>
							{ATELIER_PROCEDURAL_PALETTES.map((p) => (
								<option key={p.id} value={p.id}>
									{p.name}
								</option>
							))}
						</optgroup>
						<optgroup label={tr('Curated')}>
							{curatedExtraPalettes.map((p) => (
								<option key={p.id} value={p.id}>
									{p.name}
								</option>
							))}
						</optgroup>
					</select>
					<button
						type="button"
						title={tr('Generate OKLCH color harmony')}
						onClick={handleRandomHarmony}
						className="bg-surface border-border-subtle hover:bg-hover flex h-7 items-center gap-1 rounded border px-2 text-[11px]"
					>
						<Sparkles className="text-accent h-3.5 w-3.5" aria-hidden="true" />
					</button>
				</div>

				<div className="flex items-center gap-1.5 pl-[70px]">
					{activePalette.colors.slice(0, 5).map((hex, i) => (
						<label
							key={`${i}-${hex}`}
							title={`Click to edit palette color ${i + 1} (${hex})`}
							className="border-border-strong relative h-5 w-5 cursor-pointer overflow-hidden rounded-full border shadow-xs transition-transform hover:scale-110"
							style={{ backgroundColor: hex }}
						>
							<input
								type="color"
								value={hex.startsWith('#') && hex.length === 7 ? hex : '#c4681e'}
								onChange={(e) => handleSwatchColorChange(i, e.target.value)}
								className="sr-only"
							/>
						</label>
					))}
				</div>
			</div>

			{/* Dynamic Generator Controls */}
			<div className="border-border-subtle space-y-2 border-t pt-2">
				{visibleControls.map((ctrl) => {
					const val = mergedParams[ctrl.key]
					const defVal = (generator.defaults as Record<string, unknown>)[ctrl.key]
					if (ctrl.type === 'slider') {
						const numVal = typeof val === 'number' ? val : Number(defVal ?? ctrl.min)
						const numDef = typeof defVal === 'number' ? defVal : ctrl.min
						const decimals = ctrl.step >= 1 ? 0 : ctrl.step >= 0.1 ? 1 : 2
						return (
							<StudioSlider
								key={ctrl.key}
								label={ctrl.label}
								title={ctrl.description}
								value={numVal}
								defaultValue={numDef}
								min={ctrl.min}
								max={ctrl.max}
								step={ctrl.step}
								decimals={decimals}
								unit={ctrl.unit ?? ''}
								onChange={(v) => handleParamChange(ctrl.key, v, false)}
								onCommit={(v) => handleParamChange(ctrl.key, v, true)}
								labelClassName="text-ink-muted w-24 truncate"
								readoutClassName="font-mono-num w-11 text-right"
							/>
						)
					}
					if (ctrl.type === 'select') {
						return (
							<div key={ctrl.key} title={ctrl.description} className="flex items-center gap-2">
								<span className="text-ink-muted w-24 shrink-0 truncate">{ctrl.label}</span>
								<select
									aria-label={ctrl.label}
									value={String(val ?? defVal ?? '')}
									onChange={(e) => handleParamChange(ctrl.key, e.target.value, true)}
									className="h-7 min-w-0 flex-1 px-2 text-[11px]"
								>
									{ctrl.options.map((opt) => (
										<option key={opt.value} value={opt.value}>
											{opt.label}
										</option>
									))}
								</select>
							</div>
						)
					}
					return (
						<label
							key={ctrl.key}
							title={ctrl.description}
							className="flex cursor-pointer items-center justify-between gap-2 py-0.5"
						>
							<span className="text-ink-muted truncate">{ctrl.label}</span>
							<input
								type="checkbox"
								checked={Boolean(val)}
								onChange={(e) => handleParamChange(ctrl.key, e.target.checked, true)}
								className="accent-accent h-3.5 w-3.5 rounded"
							/>
						</label>
					)
				})}
			</div>

			{/* v0.3.0 Native Tiling & Height Map Modes */}
			{(generator.supportsTileable || generator.supportsHeightMap) && (
				<div className="border-border-subtle flex flex-wrap items-center justify-between gap-2 border-t pt-2">
					{generator.supportsTileable && (
						<label
							title={tr('Toroidal periodic math — edges wrap seamlessly without seams')}
							className="flex cursor-pointer items-center gap-1.5 text-[11px]"
						>
							<input
								type="checkbox"
								checked={Boolean(spec.tileable)}
								onChange={(e) => onChange({ tileable: e.target.checked }, true)}
								className="accent-accent h-3.5 w-3.5 rounded"
							/>
							<span className="text-ink font-medium">{tr('Seamless Tileable')}</span>
						</label>
					)}
					{generator.supportsHeightMap && (
						<div className="ds-segmented" role="group" aria-label={tr('Output mode')}>
							<button
								type="button"
								aria-pressed={(spec.outputMode ?? 'color') === 'color'}
								onClick={() => onChange({ outputMode: 'color' }, true)}
								className="ds-segmented-btn h-5 px-2 text-[10px]"
							>
								{tr('Color')}
							</button>
							<button
								type="button"
								title={tr('Preview monochrome elevation heightmap used for $0 3D PBR relighting')}
								aria-pressed={spec.outputMode === 'height'}
								onClick={() => onChange({ outputMode: 'height' }, true)}
								className="ds-segmented-btn h-5 px-2 text-[10px]"
							>
								{tr('Height')}
							</button>
						</div>
					)}
				</div>
			)}

			{/* Polish Controls */}
			<div className="border-border-subtle space-y-2 border-t pt-2">
				<div className="flex items-center justify-between gap-2">
					<label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
						<input
							type="checkbox"
							checked={Boolean(spec.polish.transparentBg)}
							onChange={(e) =>
								onChange({ polish: { ...spec.polish, transparentBg: e.target.checked } }, true)
							}
							className="accent-accent h-3.5 w-3.5 rounded"
						/>
						<span className="text-ink-muted">{tr('Transparent BG')}</span>
					</label>
					<label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
						<input
							type="checkbox"
							checked={Boolean(spec.polish.shadow)}
							onChange={(e) =>
								onChange({ polish: { ...spec.polish, shadow: e.target.checked } }, true)
							}
							className="accent-accent h-3.5 w-3.5 rounded"
						/>
						<span className="text-ink-muted">{tr('Drop Shadow')}</span>
					</label>
				</div>

				<StudioSlider
					label="Film Grain"
					value={spec.polish.grain ?? 0}
					defaultValue={0}
					min={0}
					max={0.09}
					step={0.005}
					displayScale={1000}
					decimals={0}
					unit=""
					onChange={(v) => onChange({ polish: { ...spec.polish, grain: v } }, false)}
					onCommit={(v) => onChange({ polish: { ...spec.polish, grain: v } }, true)}
					labelClassName="text-ink-muted w-24 truncate"
					readoutClassName="font-mono-num w-11 text-right"
				/>
			</div>
		</div>
	)
}
