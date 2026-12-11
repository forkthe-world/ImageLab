// AI Studio Inspector Tab
// -----------------------
// Description: Nano Banana 3 prompt studio, action selector, custom dimensions, reasoning effort,
// brand swatch chips, cost preview, and encrypted thought-signature trace.

import { ChevronDown, ChevronRight, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { getEffectiveKey, getProviderCapabilities } from '../../../lib/aiClient'
import { useT } from '../../../lib/i18n'
import {
	ASPECT_RATIOS,
	computeCanvasDims,
	estimateRequestCost,
	formatUsd,
	RESOLUTION_TIERS
} from '../../../lib/pricing'
import type { AiActionKind, AspectRatio, ReasoningEffort, ResolutionTier } from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { StudioSlider } from '../StudioSlider'
import { exportActiveDoodleDataUrl, getActiveCompositor } from '../Viewport'

const PROMPT_PRESETS = [
	{
		label: 'Product RGBA',
		action: 'generate' as const,
		prompt: 'Studio product shot of a matte brushed-aluminum espresso maker, crisp rim lighting'
	},
	{
		label: '3-Layer Poster',
		action: 'explode' as const,
		prompt:
			'Minimalist Swiss poster with warm travertine wall, botanical fern, and bold title "TERRA"'
	},
	{
		label: 'Isometric Diorama',
		action: 'generate' as const,
		prompt: 'Isometric architectural clay & warm wood studio room cutaway on clean backdrop'
	},
	{
		label: 'Brand Recolor',
		action: 'edit' as const,
		prompt:
			'Recolor the selected subject using the pinned Brand Kit HEX palette, keeping lighting intact'
	}
] as const

export function AiStudioTab() {
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const settings = useStudioStore((s) => s.settings)
	const busyJob = useStudioStore((s) => s.busyJob)
	const usageLedger = useStudioStore((s) => s.usageLedger)
	const action = useStudioStore((s) => s.aiAction)
	const setAction = useStudioStore((s) => s.setAiAction)
	const aiInputSource = useStudioStore((s) => s.aiInputSource)
	const setAiInputSource = useStudioStore((s) => s.setAiInputSource)
	const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)

	const [prompt, setPrompt] = useState('')
	const [resolution, setResolution] = useState<ResolutionTier>(settings.defaultResolution)
	const [aspectRatio, setAspectRatio] = useState<AspectRatio>(activeDoc.aspectRatio)
	const [customW, setCustomW] = useState(1024)
	const [customH, setCustomH] = useState(1024)
	const [useCustomPx, setUseCustomPx] = useState(false)
	const [layerCount, setLayerCount] = useState(3)
	const [transparent, setTransparent] = useState(true)
	const [effort, setEffort] = useState<ReasoningEffort>(settings.defaultEffort)
	const [webSearch, setWebSearch] = useState(settings.webSearchEnabled)
	const [continueTurn, setContinueTurn] = useState(true)
	const [bytePreserve, setBytePreserve] = useState(true)
	const [seedStr, setSeedStr] = useState('')
	const [showThoughtTrace, setShowThoughtTrace] = useState(false)

	const caps = getProviderCapabilities(settings.provider)
	const hasKey = Boolean(getEffectiveKey(settings.provider, settings))
	const estCost = estimateRequestCost({
		resolution,
		layerCount: action === 'explode' ? layerCount : 1,
		effort,
		webSearch,
		promptChars: prompt.length
	})
	const dims = computeCanvasDims(aspectRatio, resolution)
	const latestUsage = usageLedger[0]

	const aiActions: Array<{ id: AiActionKind; label: string }> = [
		{ id: 'generate', label: t('aiActionGenerate') },
		{ id: 'explode', label: t('aiActionExplode') },
		{ id: 'edit', label: t('aiActionEdit') },
		{ id: 'cutout', label: t('aiActionCutout') },
		{ id: 'normals', label: t('aiActionNormals') },
		{ id: 'depth', label: t('aiActionDepth') },
		{ id: 'segmentation', label: t('aiActionSegmentation') },
		{ id: 'upscale', label: t('aiActionUpscale') },
		{ id: 'svg_layering', label: t('aiActionSvg') }
	]

	const handleRunAi = async () => {
		const parsedSeed = seedStr.trim() ? Number(seedStr) : undefined
		let canvasSnapshotDataUrl: string | undefined
		if (aiInputSource === 'canvas' && action !== 'generate' && action !== 'svg_layering') {
			const comp = getActiveCompositor()
			if (comp) {
				canvasSnapshotDataUrl = await comp.exportCanvasDataUrl(activeDoc, false)
			}
		}
		await executeAiAction({
			action,
			prompt,
			resolution,
			aspectRatio,
			customWidth: caps.customPixelSize && useCustomPx ? customW : undefined,
			customHeight: caps.customPixelSize && useCustomPx ? customH : undefined,
			transparent,
			effort,
			webSearch,
			continueConversation: continueTurn,
			bytePreserveMask: bytePreserve,
			layerCount,
			seed: Number.isFinite(parsedSeed) ? parsedSeed : undefined,
			doodleDataUrl: exportActiveDoodleDataUrl(),
			canvasSnapshotDataUrl
		})
	}

	return (
		<div className="space-y-3">
			<div className="grid grid-cols-3 gap-1">
				{aiActions.map((act) => {
					const disabled = act.id === 'svg_layering' && !caps.svgLayering
					return (
						<button
							key={act.id}
							type="button"
							aria-disabled={disabled}
							title={disabled ? t('geminiDirectOnly') : act.label}
							onClick={() => !disabled && setAction(act.id)}
							className={`rounded border px-1.5 py-1 text-[11px] font-medium ${
								action === act.id
									? 'bg-amber-soft border-amber text-amber'
									: disabled
										? 'border-border-subtle opacity-40'
										: 'bg-surface border-border-subtle hover:bg-hover'
							}`}
						>
							{act.label}
						</button>
					)
				})}
			</div>

			{!caps.svgLayering && <p className="text-ink-faint text-[10px]">{t('geminiDirectOnly')}</p>}

			<textarea
				rows={4}
				value={prompt}
				onChange={(e) => setPrompt(e.target.value)}
				placeholder={t('promptPlaceholder')}
				className="bg-surface border-border-strong w-full resize-y rounded border p-2 text-xs"
			/>

			<div className="flex flex-wrap gap-1">
				{PROMPT_PRESETS.map((pr) => (
					<button
						key={pr.label}
						type="button"
						onClick={() => {
							setAction(pr.action)
							setPrompt(pr.prompt)
						}}
						className="bg-elevated hover:bg-hover rounded px-1.5 py-0.5 text-[10px]"
					>
						{pr.label}
					</button>
				))}
			</div>

			{action !== 'generate' && action !== 'svg_layering' && (
				<div className="bg-surface border-border-subtle flex items-center justify-between rounded border p-1 text-[11px]">
					<button
						type="button"
						onClick={() => setAiInputSource('layer')}
						className={`flex-1 rounded py-0.5 ${
							aiInputSource === 'layer' ? 'bg-accent text-on-accent font-medium' : 'text-ink-muted'
						}`}
					>
						{t('inputSourceLayer')}
					</button>
					<button
						type="button"
						onClick={() => setAiInputSource('canvas')}
						className={`flex-1 rounded py-0.5 ${
							aiInputSource === 'canvas' ? 'bg-accent text-on-accent font-medium' : 'text-ink-muted'
						}`}
					>
						{t('inputSourceCanvas')}
					</button>
				</div>
			)}

			{activeDoc.brandKit.swatches.length > 0 && (
				<div className="flex flex-wrap gap-1">
					{activeDoc.brandKit.swatches.map((sw) => (
						<button
							key={sw.id}
							type="button"
							onClick={() => setPrompt((p) => (p ? `${p} ${sw.hex}` : sw.hex))}
							className="bg-surface border-border-subtle hover:bg-hover flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px]"
						>
							<span
								className="inline-block h-2.5 w-2.5 rounded-full"
								style={{ backgroundColor: sw.hex }}
							/>
							<span>{sw.hex}</span>
						</button>
					))}
				</div>
			)}

			<div className="grid grid-cols-2 gap-2">
				<label className="space-y-1">
					<span className="text-ink-muted block text-[11px]">{t('resolution')}</span>
					<select
						value={resolution}
						onChange={(e) => setResolution(e.target.value as ResolutionTier)}
						className="bg-surface border-border-subtle w-full rounded border px-2 py-1"
					>
						{RESOLUTION_TIERS.map((r) => (
							<option key={r} value={r}>
								{r}
							</option>
						))}
					</select>
				</label>
				<label className="space-y-1">
					<span className="text-ink-muted block text-[11px]">{t('aspectRatio')}</span>
					<select
						value={aspectRatio}
						onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
						disabled={caps.customPixelSize && useCustomPx}
						className="bg-surface border-border-subtle w-full rounded border px-2 py-1"
					>
						{ASPECT_RATIOS.map((ar) => (
							<option key={ar} value={ar}>
								{ar}
							</option>
						))}
					</select>
				</label>
			</div>

			<div className="text-ink-faint font-mono-num flex items-center justify-between text-[10px]">
				<span>
					Target:{' '}
					{useCustomPx && caps.customPixelSize
						? `${customW}×${customH}`
						: `${dims.width}×${dims.height}`}{' '}
					px
				</span>
				{caps.customPixelSize && (
					<label className="flex items-center gap-1">
						<input
							type="checkbox"
							checked={useCustomPx}
							onChange={(e) => setUseCustomPx(e.target.checked)}
						/>
						<span>Custom px</span>
					</label>
				)}
			</div>

			{caps.customPixelSize && useCustomPx && (
				<div className="grid grid-cols-2 gap-2">
					<input
						type="number"
						min={512}
						max={5632}
						step={32}
						value={customW}
						onChange={(e) => setCustomW(Number(e.target.value))}
						className="bg-surface border-border-subtle rounded border px-2 py-1"
					/>
					<input
						type="number"
						min={512}
						max={5632}
						step={32}
						value={customH}
						onChange={(e) => setCustomH(Number(e.target.value))}
						className="bg-surface border-border-subtle rounded border px-2 py-1"
					/>
				</div>
			)}

			{action === 'explode' && (
				<StudioSlider
					label={t('layerCount')}
					value={layerCount}
					defaultValue={3}
					min={3}
					max={6}
					step={1}
					decimals={0}
					onChange={(v) => setLayerCount(v)}
					labelClassName="text-ink-muted"
					trackClassName="w-28"
					readoutClassName="font-mono-num w-6 text-right"
				/>
			)}

			<div className="grid grid-cols-2 gap-2">
				<label className="space-y-1">
					<span className="text-ink-muted block text-[11px]">{t('thinkingEffort')}</span>
					<select
						value={effort}
						onChange={(e) => setEffort(e.target.value as ReasoningEffort)}
						className="bg-surface border-border-subtle w-full rounded border px-2 py-1"
					>
						<option value="none">none</option>
						<option value="minimal">minimal</option>
						<option value="high">high</option>
					</select>
				</label>
				<label className="space-y-1">
					<span className="text-ink-muted block text-[11px]">{t('seedOptional')}</span>
					<input
						type="number"
						value={seedStr}
						onChange={(e) => setSeedStr(e.target.value)}
						placeholder="auto"
						className="bg-surface border-border-subtle w-full rounded border px-2 py-1"
					/>
				</label>
			</div>

			<div className="space-y-1.5 text-[11px]">
				<label className="flex items-center gap-2">
					<input
						type="checkbox"
						checked={transparent}
						onChange={(e) => setTransparent(e.target.checked)}
					/>
					<span>{t('transparentRgba')}</span>
				</label>
				<label className="flex items-center gap-2">
					<input
						type="checkbox"
						checked={webSearch}
						onChange={(e) => setWebSearch(e.target.checked)}
					/>
					<span>{t('webSearch')} (+$0.014)</span>
				</label>
				<label className="flex items-center gap-2">
					<input
						type="checkbox"
						checked={continueTurn}
						onChange={(e) => setContinueTurn(e.target.checked)}
					/>
					<span>
						{t('continueTurn')} ({activeDoc.conversation.length})
					</span>
				</label>
				{action === 'edit' && (
					<label className="flex items-center gap-2">
						<input
							type="checkbox"
							checked={bytePreserve}
							onChange={(e) => setBytePreserve(e.target.checked)}
						/>
						<span>{t('bytePreserveMask')}</span>
					</label>
				)}
			</div>

			{hasKey ? (
				<button
					type="button"
					disabled={Boolean(busyJob)}
					onClick={() => void handleRunAi()}
					className="bg-amber text-on-accent flex w-full items-center justify-center gap-2 rounded py-2 font-semibold disabled:opacity-50"
				>
					<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
					<span>
						{t('runAi')} · {t('estimatedCost')} {formatUsd(estCost)}
					</span>
				</button>
			) : (
				<button
					type="button"
					onClick={() => setSettingsOpen(true)}
					className="bg-amber-soft text-amber border-amber w-full rounded border py-2 font-medium"
				>
					{t('openSettingsForKeys')}
				</button>
			)}

			{latestUsage && (
				<div className="border-border-subtle bg-surface rounded border p-2 text-[11px]">
					<button
						type="button"
						onClick={() => setShowThoughtTrace(!showThoughtTrace)}
						className="flex w-full items-center justify-between font-medium"
					>
						<span>{t('thinkingTrace')}</span>
						{showThoughtTrace ? (
							<ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
						) : (
							<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
						)}
					</button>
					<div className="font-mono-num text-ink-muted mt-1 flex justify-between text-[10px]">
						<span>
							{latestUsage.resolution} · {latestUsage.imageTokens} img tok
						</span>
						<span>
							{formatUsd(latestUsage.costUsd)} · {(latestUsage.durationMs / 1000).toFixed(1)}s
						</span>
					</div>
					{showThoughtTrace && (
						<p className="text-ink-muted mt-1.5 max-h-32 overflow-y-auto text-[10px] whitespace-pre-wrap">
							{latestUsage.reasoningText || 'Encrypted thought signature preserved.'}
						</p>
					)}
				</div>
			)}
		</div>
	)
}
