// Marquee, Lasso & Smart Selection Suite Options
// ----------------------------------------------
// Description: Focused options bar for Marquee (M), Lasso (L), and Smart Select (W),
// keeping sub-variants scoped to the active tool for maximum clarity and horizontal breathing room.

import { Loader2, Sparkles, UserCheck } from 'lucide-react'
import { useState } from 'react'
import { computeAdaptiveSmartBrushMax } from '../../../lib/brushGeometry'
import { useT, useTr } from '../../../lib/i18n'
import type { SelectionBooleanOp, SmartRangeKind } from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { MarqueeShapeIcon } from '../StudioIcons'
import { StudioSlider } from '../StudioSlider'
import { LASSO_KINDS, MARQUEE_KINDS, SMART_SELECT_KINDS } from '../toolVariants'
import { getActiveCompositor } from '../Viewport'
import { OptionsMorePopover } from './OptionsMorePopover'

export function MarqueeOptions() {
	const tr = useTr()
	const t = useT()
	const activeTool = useStudioStore((s) => s.activeTool)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const marqueeKind = useStudioStore((s) => s.marqueeKind)
	const lassoKind = useStudioStore((s) => s.lassoKind)
	const smartSelectKind = useStudioStore((s) => s.smartSelectKind)
	const marqueeShape = useStudioStore((s) => s.marqueeShape)
	const magneticSnapRadius = useStudioStore((s) => s.magneticSnapRadius)
	const selectionBooleanOp = useStudioStore((s) => s.selectionBooleanOp)
	const lassoSmoothing = useStudioStore((s) => s.lassoSmoothing)
	const selectionFeather = useStudioStore((s) => s.selectionFeather)
	const smartTolerance = useStudioStore((s) => s.smartTolerance)
	const smartContiguous = useStudioStore((s) => s.smartContiguous)
	const smartSampleAllLayers = useStudioStore((s) => s.smartSampleAllLayers)
	const smartBrushSize = useStudioStore((s) => s.smartBrushSize)
	const smartRangeKind = useStudioStore((s) => s.smartRangeKind)
	const smartRangeMin = useStudioStore((s) => s.smartRangeMin)
	const smartRangeMax = useStudioStore((s) => s.smartRangeMax)
	const smartObjectPins = useStudioStore((s) => s.smartObjectPins)
	const smartSelectBusy = useStudioStore((s) => s.smartSelectBusy)
	const activeSelection = useStudioStore((s) => s.activeSelection)

	const setMarqueeKind = useStudioStore((s) => s.setMarqueeKind)
	const setLassoKind = useStudioStore((s) => s.setLassoKind)
	const setSmartSelectKind = useStudioStore((s) => s.setSmartSelectKind)
	const setMagneticSnapRadius = useStudioStore((s) => s.setMagneticSnapRadius)
	const setSelectionBooleanOp = useStudioStore((s) => s.setSelectionBooleanOp)
	const setLassoSmoothing = useStudioStore((s) => s.setLassoSmoothing)
	const setSelectionFeather = useStudioStore((s) => s.setSelectionFeather)
	const setSmartSelectOptions = useStudioStore((s) => s.setSmartSelectOptions)
	const setSmartObjectPins = useStudioStore((s) => s.setSmartObjectPins)
	const selectSubjectLocal = useStudioStore((s) => s.selectSubjectLocal)
	const selectBySemanticPrompt = useStudioStore((s) => s.selectBySemanticPrompt)
	const applySmartRangeSelection = useStudioStore((s) => s.applySmartRangeSelection)

	const [semanticQuery, setSemanticQuery] = useState('')

	return (
		<div className="flex items-center gap-2">
			{/* Scoped Sub-Variant Pills */}
			{activeTool === 'marquee' && (
				<div className="ds-segmented" role="group" aria-label={tr('Marquee shape')}>
					{MARQUEE_KINDS.map((m) => (
						<button
							key={m.id}
							type="button"
							title={m.label}
							aria-label={m.label}
							aria-pressed={marqueeKind === m.id}
							onClick={() => setMarqueeKind(m.id)}
							className="ds-segmented-btn gap-1 px-1.5 text-[11px]"
						>
							<MarqueeShapeIcon shape={m.id} className="h-3.5 w-3.5" />
							<span>{m.short}</span>
						</button>
					))}
				</div>
			)}

			{activeTool === 'lasso' && (
				<div className="ds-segmented" role="group" aria-label={tr('Lasso mode')}>
					{LASSO_KINDS.map((m) => (
						<button
							key={m.id}
							type="button"
							title={m.label}
							aria-label={m.label}
							aria-pressed={lassoKind === m.id}
							onClick={() => setLassoKind(m.id)}
							className="ds-segmented-btn gap-1 px-1.5 text-[11px]"
						>
							<MarqueeShapeIcon shape={m.id} className="h-3.5 w-3.5" />
							<span>{m.short}</span>
						</button>
					))}
				</div>
			)}

			{activeTool === 'smart-select' && (
				<div className="ds-segmented" role="group" aria-label={tr('Smart selection mode')}>
					{SMART_SELECT_KINDS.map((m) => (
						<button
							key={m.id}
							type="button"
							title={m.label}
							aria-label={m.label}
							aria-pressed={smartSelectKind === m.id}
							onClick={() => setSmartSelectKind(m.id)}
							className="ds-segmented-btn gap-1 px-1.5 text-[11px]"
						>
							<MarqueeShapeIcon shape={m.id} className="h-3.5 w-3.5" />
							<span>{m.short}</span>
						</button>
					))}
				</div>
			)}

			{/* Boolean Selection Mode (Replace / Add / Subtract / Intersect) */}
			<div
				className="ds-segmented"
				title={tr('Selection combination mode (Shift add · Alt subtract)')}
			>
				{(
					[
						['replace', 'New', 'Replace selection'],
						['add', '+', 'Add to selection (Shift)'],
						['subtract', '−', 'Subtract from selection (Alt)'],
						['intersect', '∩', 'Intersect selection (Shift+Alt)']
					] as ReadonlyArray<[SelectionBooleanOp, string, string]>
				).map(([op, sym, tip]) => (
					<button
						key={op}
						type="button"
						aria-pressed={selectionBooleanOp === op}
						title={tip}
						onClick={() => setSelectionBooleanOp(op)}
						className="ds-segmented-btn px-1.5 font-mono text-[10.5px]"
					>
						{sym}
					</button>
				))}
			</div>

			{/* One-Click Local WebGPU Select Subject */}
			{activeTool === 'smart-select' && (
				<button
					type="button"
					disabled={Boolean(smartSelectBusy)}
					onClick={() => void selectSubjectLocal(getActiveCompositor())}
					title={tr('Local WebGPU Subject & Hair Matting (BiRefNet-Lite · MIT · $0 offline)')}
					className="border-border-subtle hover:bg-hover flex items-center gap-1 rounded border px-2 text-[11px] font-medium whitespace-nowrap disabled:opacity-50"
				>
					{smartSelectBusy ? (
						<Loader2 className="text-accent h-3 w-3 animate-spin" aria-hidden="true" />
					) : (
						<UserCheck className="text-accent h-3 w-3" aria-hidden="true" />
					)}
					<span>{t('selectSubject')}</span>
				</button>
			)}

			{marqueeShape === 'lasso' && (
				<StudioSlider
					label="Smooth"
					value={lassoSmoothing}
					defaultValue={0.3}
					min={0}
					max={1}
					step={0.05}
					displayScale={100}
					decimals={0}
					unit="%"
					onChange={setLassoSmoothing}
					className="flex items-center gap-1.5 text-[11px]"
					labelClassName="text-ink-muted shrink-0"
					trackClassName="w-14"
					readoutClassName="font-mono-num w-8 text-right"
				/>
			)}

			{marqueeShape === 'magnetic-lasso' && (
				<StudioSlider
					label="Snap"
					value={magneticSnapRadius}
					defaultValue={14}
					min={4}
					max={40}
					step={1}
					decimals={0}
					unit="px"
					title={tr('Edge-detection search radius around cursor')}
					onChange={setMagneticSnapRadius}
					className="flex items-center gap-1.5 text-[11px]"
					labelClassName="text-ink-muted shrink-0"
					trackClassName="w-14"
					readoutClassName="font-mono-num w-8 text-right"
				/>
			)}

			{(marqueeShape === 'smart-wand' || marqueeShape === 'smart-brush') && (
				<>
					{marqueeShape === 'smart-brush' && (
						<StudioSlider
							label="Size"
							value={smartBrushSize}
							defaultValue={28}
							min={4}
							max={computeAdaptiveSmartBrushMax(activeDoc.width, activeDoc.height)}
							step={1}
							curve={2.2}
							decimals={0}
							unit="px"
							onChange={(v) => setSmartSelectOptions({ brushSize: v })}
							className="flex items-center gap-1.5 text-[11px]"
							labelClassName="text-ink-muted shrink-0"
							trackClassName="w-16"
							readoutClassName="font-mono-num w-10 text-right"
						/>
					)}
					<StudioSlider
						label="ΔE"
						value={smartTolerance}
						defaultValue={24}
						min={2}
						max={90}
						step={1}
						decimals={0}
						onChange={(v) => setSmartSelectOptions({ tolerance: v })}
						className="flex items-center gap-1.5 text-[11px]"
						labelClassName="text-ink-muted shrink-0"
						trackClassName="w-14"
						readoutClassName="font-mono-num w-6 text-right"
					/>
				</>
			)}

			{marqueeShape === 'smart-object' && smartObjectPins.length > 0 && (
				<button
					type="button"
					onClick={() => setSmartObjectPins([])}
					title={tr('Clear active Smart Object +/- pins')}
					className="bg-accent-soft text-accent rounded border border-transparent px-1.5 font-mono text-[10px] whitespace-nowrap"
				>
					+{smartObjectPins.filter((p) => p.label === 1).length} / −
					{smartObjectPins.filter((p) => p.label === 0).length} ×
				</button>
			)}

			{marqueeShape === 'smart-range' && (
				<select
					id="options-smart-range-kind"
					name="smartRangeKind"
					value={smartRangeKind}
					aria-label={tr('Range selection channel')}
					onChange={(e) => {
						const nextKind = e.target.value as SmartRangeKind
						setSmartSelectOptions({ rangeKind: nextKind })
						if (nextKind === 'luminosity' || nextKind === 'depth') {
							void applySmartRangeSelection(getActiveCompositor(), { kind: nextKind })
						}
					}}
					className="bg-well border-border-subtle h-[22px] rounded border px-1.5 text-[11px]"
				>
					<option value="luminosity">{tr('Luminosity')}</option>
					<option value="color">{tr('Color (Click)')}</option>
					<option value="depth">{tr('3D Depth Slice')}</option>
					<option value="normal">{tr('3D Normal (Click)')}</option>
				</select>
			)}

			{/* Progressive Disclosure: Feather, Sampling, Semantic AI Select & Range Slices */}
			<OptionsMorePopover
				label={t('optMore')}
				title={tr('Feather, Sampling, AI Semantic Select & Range Controls')}
				activeCount={
					(selectionFeather > 0 ? 1 : 0) +
					(marqueeShape === 'smart-wand' && !smartContiguous ? 1 : 0) +
					((marqueeShape === 'smart-wand' ||
						marqueeShape === 'smart-brush' ||
						marqueeShape === 'smart-object') &&
					!smartSampleAllLayers
						? 1
						: 0)
				}
				widthClassName="w-[272px]"
			>
				<StudioSlider
					label="Feather"
					value={selectionFeather}
					defaultValue={0}
					min={0}
					max={40}
					step={1}
					decimals={0}
					unit="px"
					onChange={setSelectionFeather}
					className="flex items-center gap-1.5 text-[11px]"
					labelClassName="text-ink-muted w-14 shrink-0"
					readoutClassName="font-mono-num w-8 shrink-0 text-right"
				/>

				{(marqueeShape === 'smart-wand' ||
					marqueeShape === 'smart-brush' ||
					marqueeShape === 'smart-object') && (
					<div className="border-border-subtle space-y-1.5 border-t pt-2 text-[11px]">
						{marqueeShape === 'smart-wand' && (
							<label
								htmlFor="options-smart-contiguous"
								className="flex cursor-pointer items-center justify-between gap-2"
							>
								<span className="text-ink-muted">{t('contiguous')}</span>
								<input
									id="options-smart-contiguous"
									name="smartContiguous"
									type="checkbox"
									checked={smartContiguous}
									onChange={(e) => setSmartSelectOptions({ contiguous: e.target.checked })}
								/>
							</label>
						)}
						<label
							htmlFor="options-smart-sample-all"
							className="flex cursor-pointer items-center justify-between gap-2"
						>
							<span className="text-ink-muted">{t('sampleAllLayers')}</span>
							<input
								id="options-smart-sample-all"
								name="smartSampleAllLayers"
								type="checkbox"
								checked={smartSampleAllLayers}
								onChange={(e) => setSmartSelectOptions({ sampleAllLayers: e.target.checked })}
							/>
						</label>
					</div>
				)}

				{marqueeShape === 'smart-object' && (
					<form
						onSubmit={(e) => {
							e.preventDefault()
							if (!semanticQuery.trim() || smartSelectBusy) return
							void selectBySemanticPrompt(semanticQuery, getActiveCompositor())
						}}
						className="border-border-subtle flex items-center gap-1.5 border-t pt-2"
					>
						<input
							id="options-semantic-select"
							name="semanticSelectPrompt"
							type="text"
							value={semanticQuery}
							onChange={(e) => setSemanticQuery(e.target.value)}
							placeholder={t('aiSelectPlaceholder')}
							aria-label={tr('Semantic AI selection prompt')}
							className="bg-well border-border-subtle h-6 min-w-0 flex-1 rounded border px-2 text-[11px]"
						/>
						<button
							type="submit"
							disabled={!semanticQuery.trim() || Boolean(smartSelectBusy)}
							title={tr('Run BYOK Nano Banana 3 semantic selection')}
							className="border-border-subtle bg-panel hover:bg-hover flex h-6 shrink-0 items-center gap-1 rounded border px-2 text-[11px] whitespace-nowrap disabled:opacity-40"
						>
							<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
							<span>{tr('Select')}</span>
						</button>
					</form>
				)}

				{marqueeShape === 'smart-range' && (
					<div className="border-border-subtle space-y-2 border-t pt-2 text-[11px]">
						{(smartRangeKind === 'luminosity' || smartRangeKind === 'depth') && (
							<>
								<div className="ds-segmented w-full">
									{(smartRangeKind === 'depth'
										? ([
												['Far', 0, 0.38],
												['Mid', 0.3, 0.72],
												['Near', 0.62, 1]
											] as const)
										: ([
												['Shadows', 0, 0.34],
												['Mids', 0.28, 0.72],
												['Highs', 0.65, 1]
											] as const)
									).map(([label, lo, hi]) => (
										<button
											key={label}
											type="button"
											onClick={() => {
												setSmartSelectOptions({ rangeMin: lo, rangeMax: hi })
												void applySmartRangeSelection(getActiveCompositor(), {
													min: lo,
													max: hi
												})
											}}
											className="ds-segmented-btn flex-1 px-1.5 text-[10px]"
										>
											{label}
										</button>
									))}
								</div>
								<StudioSlider
									label="Min"
									value={smartRangeMin}
									defaultValue={0.62}
									min={0}
									max={1}
									step={0.02}
									displayScale={100}
									decimals={0}
									unit="%"
									onChange={(v) => setSmartSelectOptions({ rangeMin: v })}
									onCommit={() => void applySmartRangeSelection(getActiveCompositor())}
									labelClassName="text-ink-muted w-10 shrink-0"
									readoutClassName="font-mono-num w-8 shrink-0 text-right"
								/>
								<StudioSlider
									label="Max"
									value={smartRangeMax}
									defaultValue={1}
									min={0}
									max={1}
									step={0.02}
									displayScale={100}
									decimals={0}
									unit="%"
									onChange={(v) => setSmartSelectOptions({ rangeMax: v })}
									onCommit={() => void applySmartRangeSelection(getActiveCompositor())}
									labelClassName="text-ink-muted w-10 shrink-0"
									readoutClassName="font-mono-num w-8 shrink-0 text-right"
								/>
							</>
						)}
						{(smartRangeKind === 'color' || smartRangeKind === 'normal') && (
							<StudioSlider
								label={smartRangeKind === 'normal' ? 'Angle' : 'ΔE'}
								value={smartTolerance}
								defaultValue={24}
								min={4}
								max={90}
								step={1}
								decimals={0}
								unit={smartRangeKind === 'normal' ? '°' : ''}
								onChange={(v) => setSmartSelectOptions({ tolerance: v })}
								labelClassName="text-ink-muted w-12 shrink-0"
								readoutClassName="font-mono-num w-8 shrink-0 text-right"
							/>
						)}
					</div>
				)}
			</OptionsMorePopover>

			{!activeSelection && (
				<span className="text-ink-muted hidden text-[11px] whitespace-nowrap 2xl:inline">
					{marqueeShape === 'smart-object'
						? tr('Click +pin · Alt+Click −pin · Drag box')
						: marqueeShape === 'smart-brush'
							? tr('Drag to snap edges · Alt subtract')
							: marqueeShape === 'smart-wand'
								? tr('Click CIELAB color · Shift add · Alt subtract')
								: marqueeShape === 'smart-range'
									? tr('Click canvas or pick slice')
									: marqueeShape === 'magnetic-lasso'
										? tr('Drag or click near edges · Enter/Dbl-click close')
										: marqueeShape === 'poly-lasso'
											? tr('Click points · Shift 45° · Dbl-click/Enter close')
											: tr('Drag to select · Shift add · Alt subtract')}
				</span>
			)}
		</div>
	)
}
