// Relight 3D & Depth FX Inspector Tab
// -------------------------------------
// Description: Quick channel inspection, AI/GPU De-Light, GGX PBR relighting, per-layer material
// overrides, Depth-Slice Z gizmo, multi-light rack with Kelvin gels, Render Polish, and Depth FX.

import { Copy, Crosshair, Plus, Sparkles, SunMedium, Trash2, X } from 'lucide-react'
import { useT } from '../../../lib/i18n'
import { normalizeSelectedIds } from '../../../lib/layerSelection'
import { estimateRequestCost, formatUsd } from '../../../lib/pricing'
import type { ToneMapperMode, ViewChannel } from '../../../lib/types'
import {
	computeLayerBaseZ,
	DEFAULT_LAYER_DEPTH_SPREAD,
	DEFAULT_SHADOW_SOFTNESS,
	DEFAULT_SHADOW_STRENGTH
} from '../../../lib/webgl/pbrMath'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { DepthSliceGizmo } from '../DepthSliceGizmo'
import { ChannelIcon, PresetSphereIcon } from '../StudioIcons'
import { StudioSlider } from '../StudioSlider'
import { getActiveCompositor } from '../Viewport'

const KELVIN_GEL_SWATCHES = [
	{ label: '2700K', hex: '#ffb46b' },
	{ label: '3200K', hex: '#ffd1a3' },
	{ label: '5600K', hex: '#fff9f2' },
	{ label: '7500K', hex: '#cfe2ff' },
	{ label: 'CTO', hex: '#ff9a3c' },
	{ label: 'CTB', hex: '#66a6ff' },
	{ label: 'Amber', hex: '#e58e45' },
	{ label: 'Teal', hex: '#2dd4bf' }
] as const

export function RelightInspectorTab() {
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const selectedLightId = useStudioStore((s) => s.selectedLightId)
	const busyJob = useStudioStore((s) => s.busyJob)
	const rawSelectedIds = useStudioStore((s) => s.selectedLayerIds)
	const viewChannel = useStudioStore((s) => s.viewChannel)
	const pickingFocus = useStudioStore((s) => s.pickingFocus)

	const setSelectedLightId = useStudioStore((s) => s.setSelectedLightId)
	const setPickingFocus = useStudioStore((s) => s.setPickingFocus)
	const setViewChannel = useStudioStore((s) => s.setViewChannel)
	const toggleInspectChannel = useStudioStore((s) => s.toggleInspectChannel)
	const updateLayer = useStudioStore((s) => s.updateLayer)
	const updateRelight = useStudioStore((s) => s.updateRelight)
	const updateLayerRelight = useStudioStore((s) => s.updateLayerRelight)
	const addLight = useStudioStore((s) => s.addLight)
	const updateLight = useStudioStore((s) => s.updateLight)
	const removeLight = useStudioStore((s) => s.removeLight)
	const duplicateLight = useStudioStore((s) => s.duplicateLight)
	const applyLightingPreset = useStudioStore((s) => s.applyLightingPreset)
	const updateDepthFx = useStudioStore((s) => s.updateDepthFx)
	const commitHistory = useStudioStore((s) => s.commitHistory)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)
	const generatePbrMap = useStudioStore((s) => s.generatePbrMap)
	const clearPerceptionMap = useStudioStore((s) => s.clearPerceptionMap)
	const runRelightPolish = useStudioStore((s) => s.runRelightPolish)
	const copyPerceptionMaps = useStudioStore((s) => s.copyPerceptionMaps)
	const generatePerceptionMapsBatch = useStudioStore((s) => s.generatePerceptionMapsBatch)

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const selectedIds = normalizeSelectedIds(
		activeDoc.layers.map((l) => l.id),
		rawSelectedIds,
		activeDoc.selectedLayerId
	)
	const selectedIdSet = new Set(selectedIds)
	const allRasterLayers = activeDoc.layers.filter((l) => Boolean(l.srcDataUrl))
	const visibleRasterLayers = allRasterLayers.filter((l) => l.visible)
	const selectedRasterLayers = allRasterLayers.filter((l) => selectedIdSet.has(l.id))
	const batchNormalsTargets =
		selectedRasterLayers.length > 1
			? selectedRasterLayers
			: visibleRasterLayers.filter((l) => !l.perception.normalDataUrl)
	const batchDepthTargets =
		selectedRasterLayers.length > 1
			? selectedRasterLayers
			: visibleRasterLayers.filter((l) => !l.perception.depthDataUrl)
	const singleMap1kCost = estimateRequestCost({
		resolution: '1K',
		layerCount: 1,
		effort: 'minimal',
		webSearch: false,
		promptChars: 360
	})
	const hasAny3dMap = (l: typeof selectedLayer) =>
		Boolean(l?.perception.normalDataUrl || l?.perception.depthDataUrl)
	const layerDepthSpread = activeDoc.relight.layerDepthSpread ?? DEFAULT_LAYER_DEPTH_SPREAD
	const globalMetallic = activeDoc.relight.metallic ?? 0
	const castShadowsOn = activeDoc.relight.castShadows !== false
	const shadowStrength = activeDoc.relight.shadowStrength ?? DEFAULT_SHADOW_STRENGTH
	const shadowSoftness = activeDoc.relight.shadowSoftness ?? DEFAULT_SHADOW_SOFTNESS

	const mapDonor = (() => {
		if (hasAny3dMap(selectedLayer)) return selectedLayer
		const selIdx = selectedLayer
			? activeDoc.layers.findIndex((l) => l.id === selectedLayer.id)
			: activeDoc.layers.length
		for (let i = selIdx - 1; i >= 0; i--) {
			const cand = activeDoc.layers[i]
			if (!cand.visible && hasAny3dMap(cand)) return cand
		}
		return allRasterLayers.find((l) => hasAny3dMap(l))
	})()
	const mapShareTargets = mapDonor
		? (selectedRasterLayers.length > 1 ? selectedRasterLayers : visibleRasterLayers).filter(
				(l) => l.id !== mapDonor.id
			)
		: []

	return (
		<div className="space-y-3">
			{selectedLayer && !selectedLayer.perception.normalDataUrl && (
				<div className="bg-amber-soft border-amber/40 space-y-1.5 rounded border p-2 text-[11px]">
					<p>{t('needsNormalsHint')}</p>
					<button
						type="button"
						onClick={() =>
							void executeAiAction({
								action: 'normals',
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
						className="bg-amber text-on-accent w-full rounded py-1 font-medium"
					>
						{t('generateNormalsDepth')}
					</button>
				</div>
			)}

			{/* Quick Inspect */}
			<div className="bg-surface border-border-subtle space-y-1 rounded border p-1.5">
				<div className="text-ink-muted text-[10px] font-semibold uppercase">
					{t('quickInspect')}
				</div>
				<div className="space-y-1">
					<div className="ds-segmented grid w-full grid-cols-3">
						{(
							[
								['composite', t('channelComposite'), true],
								['albedo', t('channelAlbedo'), Boolean(selectedLayer?.perception.albedoDataUrl)],
								['normals', t('channelNormals'), Boolean(selectedLayer?.perception.normalDataUrl)]
							] as Array<[ViewChannel, string, boolean]>
						).map(([ch, label, has]) => (
							<button
								key={ch}
								type="button"
								aria-pressed={viewChannel === ch}
								onClick={() =>
									ch === 'composite'
										? setViewChannel('composite')
										: toggleInspectChannel(ch, selectedLayer?.id)
								}
								className="ds-segmented-btn px-1 text-[10px]"
							>
								<ChannelIcon
									channel={ch}
									className={`h-3.5 w-3.5 shrink-0 ${has ? '' : 'opacity-55'}`}
								/>
								<span>{label}</span>
								{ch !== 'composite' && has && (
									<span className="bg-accent inline-block h-1.5 w-1.5 shrink-0 rounded-full" />
								)}
							</button>
						))}
					</div>
					<div className="ds-segmented grid w-full grid-cols-2">
						{(
							[
								['depth', t('channelDepth'), Boolean(selectedLayer?.perception.depthDataUrl)],
								[
									'segmentation',
									t('channelSeg'),
									Boolean(selectedLayer?.perception.segmentationDataUrl)
								]
							] as Array<[ViewChannel, string, boolean]>
						).map(([ch, label, has]) => (
							<button
								key={ch}
								type="button"
								aria-pressed={viewChannel === ch}
								onClick={() => toggleInspectChannel(ch, selectedLayer?.id)}
								className="ds-segmented-btn px-1 text-[10px]"
							>
								<ChannelIcon
									channel={ch}
									className={`h-3.5 w-3.5 shrink-0 ${has ? '' : 'opacity-55'}`}
								/>
								<span>{label}</span>
								{has && (
									<span className="bg-accent inline-block h-1.5 w-1.5 shrink-0 rounded-full" />
								)}
							</button>
						))}
					</div>
				</div>
			</div>

			{/* Remove Original Shadows (De-Light) */}
			<div className="bg-surface border-border-subtle space-y-1.5 rounded border p-2 text-[11px]">
				<div className="flex items-center justify-between gap-1">
					<span className="text-ink-muted text-[10px] font-semibold uppercase">
						{t('delightSectionTitle')}
					</span>
					{selectedLayer?.perception.albedoDataUrl ? (
						<div className="flex shrink-0 items-center gap-1">
							<span className="text-accent-ink text-[9.5px] font-semibold">
								{t('delightActiveBadge')}
							</span>
							<button
								type="button"
								title={t('clearMap')}
								onClick={() => clearPerceptionMap(selectedLayer.id, 'albedo')}
								className="text-ink-faint hover:text-danger"
							>
								<X className="h-3 w-3" aria-hidden="true" />
							</button>
						</div>
					) : (
						<span className="text-ink-faint shrink-0 text-[9.5px]">{t('delightRawBadge')}</span>
					)}
				</div>
				<StudioSlider
					label={t('delightGpuSlider')}
					value={activeDoc.relight.delightStrength ?? 0}
					defaultValue={0}
					min={0}
					max={1}
					step={0.02}
					displayScale={100}
					decimals={0}
					unit="%"
					onChange={(v) => updateRelight({ delightStrength: v })}
					onCommit={() => commitHistory('De-Light Shadows', 'relight')}
					labelClassName="text-ink-muted shrink-0 whitespace-nowrap"
					readoutClassName="font-mono-num w-9 text-right"
				/>
				{selectedLayer?.srcDataUrl && !selectedLayer.perception.albedoDataUrl && (
					<button
						type="button"
						disabled={Boolean(busyJob)}
						onClick={() => void generatePbrMap(selectedLayer.id, 'albedo', '1K')}
						className="ds-btn ds-btn-primary h-7 w-full justify-center gap-1.5 text-[11px] disabled:opacity-40"
					>
						<Sparkles className="h-3 w-3" aria-hidden="true" />
						<span>{t('delightAiBtn')}</span>
						<span className="font-mono-num text-[10px] opacity-85">
							(~
							{formatUsd(
								estimateRequestCost({
									resolution: '1K',
									layerCount: 1,
									effort: 'high',
									webSearch: false,
									promptChars: 520
								})
							)}
							)
						</span>
					</button>
				)}
			</div>

			<label htmlFor="relight-enabled" className="flex items-center justify-between font-medium">
				<span>{t('lightingEnabled')}</span>
				<input
					id="relight-enabled"
					name="relightEnabled"
					type="checkbox"
					checked={activeDoc.relight.enabled}
					onChange={(e) => updateRelight({ enabled: e.target.checked }, true)}
				/>
			</label>

			<label htmlFor="relight-depth-bump" className="flex items-center justify-between text-[11px]">
				<span className="text-ink-muted">{t('depthBumpFallback')}</span>
				<input
					id="relight-depth-bump"
					name="relightBumpFromDepth"
					type="checkbox"
					checked={activeDoc.relight.bumpFromDepth}
					onChange={(e) => updateRelight({ bumpFromDepth: e.target.checked }, true)}
				/>
			</label>

			<div className="ds-segmented grid w-full grid-cols-5">
				{(['studio', 'golden', 'cyber', 'noir', 'flat'] as const).map((preset) => (
					<button
						key={preset}
						type="button"
						onClick={() => applyLightingPreset(preset)}
						className="ds-segmented-btn h-auto flex-col gap-0.5 px-0.5 py-1 text-[9.5px] capitalize"
					>
						<PresetSphereIcon preset={preset} className="h-4 w-4 shrink-0" />
						<span>{preset}</span>
					</button>
				))}
			</div>

			<div className="space-y-1.5 text-[11px]">
				<StudioSlider
					label={t('ambientLight')}
					value={activeDoc.relight.ambientIntensity}
					defaultValue={0.28}
					min={0}
					max={1}
					step={0.02}
					onChange={(v) => updateRelight({ ambientIntensity: v })}
					onCommit={() => commitHistory('Relight 3D', 'relight')}
					labelClassName="text-ink-muted w-[104px] shrink-0 truncate"
					readoutClassName="font-mono-num w-8 shrink-0 text-right"
					trailing={
						<input
							id="relight-ambient-color"
							name="relightAmbientColor"
							aria-label={t('ambientLight')}
							type="color"
							value={activeDoc.relight.ambientColor}
							onChange={(e) => updateRelight({ ambientColor: e.target.value })}
							className="h-5 w-6 shrink-0 border-0 bg-transparent"
						/>
					}
				/>
				<StudioSlider
					label={t('roughness')}
					value={activeDoc.relight.roughness}
					defaultValue={0.35}
					min={0.04}
					max={1}
					step={0.02}
					onChange={(v) => updateRelight({ roughness: v })}
					onCommit={() => commitHistory('Relight 3D', 'relight')}
					labelClassName="text-ink-muted w-[104px] shrink-0 truncate"
					readoutClassName="font-mono-num w-8 shrink-0 text-right"
				/>
				<StudioSlider
					label={t('metallic')}
					value={globalMetallic}
					defaultValue={0}
					min={0}
					max={1}
					step={0.02}
					onChange={(v) => updateRelight({ metallic: v })}
					onCommit={() => commitHistory('Relight 3D', 'relight')}
					labelClassName="text-ink-muted w-[104px] shrink-0 truncate"
					readoutClassName="font-mono-num w-8 shrink-0 text-right"
				/>
				<StudioSlider
					label={t('normalStrength')}
					value={activeDoc.relight.normalStrength}
					defaultValue={1}
					min={0.2}
					max={2}
					step={0.05}
					onChange={(v) => updateRelight({ normalStrength: v })}
					onCommit={() => commitHistory('Relight 3D', 'relight')}
					labelClassName="text-ink-muted w-[104px] shrink-0 truncate"
					readoutClassName="font-mono-num w-8 shrink-0 text-right"
				/>
				<StudioSlider
					label={t('depthRelief')}
					value={activeDoc.relight.depthHeightScale ?? 0.14}
					defaultValue={0.14}
					min={0}
					max={0.35}
					step={0.01}
					onChange={(v) => updateRelight({ depthHeightScale: v })}
					onCommit={() => commitHistory('Relight 3D', 'relight')}
					labelClassName="text-ink-muted w-[104px] shrink-0 truncate"
					readoutClassName="font-mono-num w-8 shrink-0 text-right"
				/>
				<StudioSlider
					label={t('layerDepthSpread')}
					title="Separates layer planes along Z using each layer's Depth Z so lights can slip behind foreground cutouts and cast shadows."
					value={layerDepthSpread}
					defaultValue={DEFAULT_LAYER_DEPTH_SPREAD}
					min={0}
					max={1}
					step={0.02}
					onChange={(v) => updateRelight({ layerDepthSpread: v })}
					onCommit={() => commitHistory('Relight 3D', 'relight')}
					labelClassName="text-ink-muted w-[104px] shrink-0 truncate"
					readoutClassName="font-mono-num w-8 shrink-0 text-right"
				/>
				<label
					htmlFor="relight-cast-shadows"
					className="flex items-center justify-between pt-0.5 text-[11px]"
				>
					<span className="text-ink-muted">{t('castShadows')}</span>
					<input
						id="relight-cast-shadows"
						name="relightCastShadows"
						type="checkbox"
						checked={castShadowsOn}
						onChange={(e) => updateRelight({ castShadows: e.target.checked }, true)}
					/>
				</label>
				{castShadowsOn && layerDepthSpread > 0.005 && (
					<div className="grid grid-cols-2 gap-3 text-[10px]">
						<StudioSlider
							label={t('shadowStrength')}
							value={shadowStrength}
							defaultValue={DEFAULT_SHADOW_STRENGTH}
							min={0}
							max={1}
							step={0.01}
							onChange={(v) => updateRelight({ shadowStrength: v })}
							onCommit={() => commitHistory('Relight 3D', 'relight')}
							className="flex items-center gap-1 text-[10px]"
							labelClassName="text-ink-muted shrink-0"
							readoutClassName="font-mono-num w-7 shrink-0 text-right"
						/>
						<StudioSlider
							label={t('shadowSoftness')}
							value={shadowSoftness}
							defaultValue={DEFAULT_SHADOW_SOFTNESS}
							min={0.1}
							max={1.2}
							step={0.05}
							onChange={(v) => updateRelight({ shadowSoftness: v })}
							onCommit={() => commitHistory('Relight 3D', 'relight')}
							className="flex items-center gap-1 text-[10px]"
							labelClassName="text-ink-muted shrink-0"
							readoutClassName="font-mono-num w-7 shrink-0 text-right"
						/>
					</div>
				)}
				<div className="flex items-center gap-3 pt-0.5">
					<label htmlFor="relight-flip-nx" className="flex items-center gap-1.5 text-[11px]">
						<input
							id="relight-flip-nx"
							name="relightFlipNormalX"
							type="checkbox"
							checked={Boolean(activeDoc.relight.flipNormalX)}
							onChange={(e) => updateRelight({ flipNormalX: e.target.checked }, true)}
						/>
						<span className="text-ink-muted">{t('flipNormalX')}</span>
					</label>
					<label htmlFor="relight-flip-ny" className="flex items-center gap-1.5 text-[11px]">
						<input
							id="relight-flip-ny"
							name="relightFlipNormalY"
							type="checkbox"
							checked={Boolean(activeDoc.relight.flipNormalY)}
							onChange={(e) => updateRelight({ flipNormalY: e.target.checked }, true)}
						/>
						<span className="text-ink-muted">{t('flipNormalY')}</span>
					</label>
				</div>

				{/* Look-Dev: Tone Mapper, Clearcoat, Subsurface, Micro-Bump, Self-Shadow, SSAO */}
				<div className="border-border-subtle space-y-1.5 border-t pt-2">
					<label
						htmlFor="relight-tone-mapper"
						className="flex items-center justify-between gap-2 text-[11px]"
					>
						<span className="text-ink-muted shrink-0">{t('toneMapperLabel')}</span>
						<select
							id="relight-tone-mapper"
							name="relightToneMapper"
							value={activeDoc.relight.toneMapper ?? 'aces'}
							onChange={(e) =>
								updateRelight({ toneMapper: e.target.value as ToneMapperMode }, true)
							}
							className="ds-select px-1.5 py-0.5 text-[11px]"
						>
							<option value="aces">ACES Filmic</option>
							<option value="agx">AgX (Vivid)</option>
							<option value="pbr-neutral">Khronos PBR Neutral</option>
							<option value="reinhard">Reinhard</option>
							<option value="linear">Linear (Raw)</option>
						</select>
					</label>
					<StudioSlider
						label={t('clearcoat')}
						value={activeDoc.relight.clearcoat ?? 0}
						defaultValue={0}
						min={0}
						max={1}
						step={0.02}
						onChange={(v) => updateRelight({ clearcoat: v })}
						onCommit={() => commitHistory('Relight Clearcoat', 'relight')}
						labelClassName="text-ink-muted w-[104px] shrink-0 truncate"
						readoutClassName="font-mono-num w-8 shrink-0 text-right"
					/>
					{(activeDoc.relight.clearcoat ?? 0) > 0.01 && (
						<StudioSlider
							label={t('clearcoatRoughness')}
							value={activeDoc.relight.clearcoatRoughness ?? 0.15}
							defaultValue={0.15}
							min={0.04}
							max={0.8}
							step={0.02}
							onChange={(v) => updateRelight({ clearcoatRoughness: v })}
							onCommit={() => commitHistory('Relight Coat Roughness', 'relight')}
							labelClassName="text-ink-muted w-[104px] shrink-0 truncate"
							readoutClassName="font-mono-num w-8 shrink-0 text-right"
						/>
					)}
					<StudioSlider
						label={t('subsurface')}
						value={activeDoc.relight.subsurface ?? 0}
						defaultValue={0}
						min={0}
						max={1}
						step={0.02}
						onChange={(v) => updateRelight({ subsurface: v })}
						onCommit={() => commitHistory('Relight Subsurface', 'relight')}
						labelClassName="text-ink-muted w-[104px] shrink-0 truncate"
						readoutClassName="font-mono-num w-7 shrink-0 text-right"
						trailing={
							<input
								id="relight-subsurface-color"
								name="relightSubsurfaceColor"
								aria-label={t('subsurface')}
								type="color"
								value={activeDoc.relight.subsurfaceColor ?? '#ff6b4a'}
								onChange={(e) => updateRelight({ subsurfaceColor: e.target.value })}
								className="h-5 w-6 shrink-0 border-0 bg-transparent"
							/>
						}
					/>
					<StudioSlider
						label={t('microBump')}
						value={activeDoc.relight.microBump ?? 0}
						defaultValue={0}
						min={0}
						max={1}
						step={0.02}
						onChange={(v) => updateRelight({ microBump: v })}
						onCommit={() => commitHistory('Relight Micro-Bump', 'relight')}
						labelClassName="text-ink-muted w-[104px] shrink-0 truncate"
						readoutClassName="font-mono-num w-8 shrink-0 text-right"
					/>
					<StudioSlider
						label={t('selfShadows')}
						value={activeDoc.relight.selfShadowStrength ?? 0}
						defaultValue={0}
						min={0}
						max={1}
						step={0.02}
						onChange={(v) => updateRelight({ selfShadowStrength: v })}
						onCommit={() => commitHistory('Relight Self-Shadows', 'relight')}
						labelClassName="text-ink-muted w-[104px] shrink-0 truncate"
						readoutClassName="font-mono-num w-8 shrink-0 text-right"
					/>
					<StudioSlider
						label={t('ssaoStrength')}
						value={activeDoc.relight.ssaoStrength ?? 0}
						defaultValue={0}
						min={0}
						max={1}
						step={0.02}
						onChange={(v) => updateRelight({ ssaoStrength: v })}
						onCommit={() => commitHistory('Relight SSAO', 'relight')}
						labelClassName="text-ink-muted w-[104px] shrink-0 truncate"
						readoutClassName="font-mono-num w-8 shrink-0 text-right"
					/>
				</div>
			</div>

			{/* Selected layer material & Z override */}
			{selectedLayer && (
				<div className="bg-surface border-border-subtle space-y-1.5 rounded border p-2 text-[11px]">
					<div className="flex items-center justify-between gap-1">
						<span className="text-ink-muted truncate text-[10px] font-semibold uppercase">
							{t('layerMaterialTitle')} · {selectedLayer.name}
						</span>
						<div className="flex shrink-0 items-center gap-1.5">
							<span className="bg-elevated text-ink-muted font-mono-num rounded px-1 py-0.5 text-[9px]">
								{t('layerPlaneZ')}:{' '}
								{computeLayerBaseZ(selectedLayer.zDepth, layerDepthSpread).toFixed(2)}
							</span>
							{selectedLayer.relight && (
								<button
									type="button"
									onClick={() => updateLayerRelight(selectedLayer.id, undefined, true)}
									className="text-accent text-[10px] hover:underline"
								>
									{t('resetAlign')}
								</button>
							)}
						</div>
					</div>
					<div className="flex items-center gap-3 text-[10px]">
						<label htmlFor="relight-layer-receive" className="flex items-center gap-1">
							<input
								id="relight-layer-receive"
								name="relightLayerReceive"
								type="checkbox"
								checked={selectedLayer.relight?.enabled !== false}
								onChange={(e) =>
									updateLayerRelight(selectedLayer.id, { enabled: e.target.checked }, true)
								}
							/>
							<span>{t('receiveLight')}</span>
						</label>
						<label htmlFor="relight-layer-cast" className="flex items-center gap-1">
							<input
								id="relight-layer-cast"
								name="relightLayerCast"
								type="checkbox"
								checked={selectedLayer.relight?.castShadow !== false}
								onChange={(e) =>
									updateLayerRelight(selectedLayer.id, { castShadow: e.target.checked }, true)
								}
							/>
							<span>{t('castsShadow')}</span>
						</label>
					</div>
					<StudioSlider
						label={t('zDepth')}
						title="0 = front (closest to camera), 1 = back wall"
						value={selectedLayer.zDepth}
						defaultValue={0.5}
						min={0}
						max={1}
						step={0.01}
						onChange={(v) => updateLayer(selectedLayer.id, { zDepth: v })}
						onCommit={() => commitHistory('Layer Depth Z', 'relight')}
						className="flex items-center gap-1.5 text-[10px]"
						labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
						readoutClassName="font-mono-num w-8 shrink-0 text-right"
					/>
					<StudioSlider
						label={t('lightMix')}
						value={selectedLayer.relight?.intensity ?? 1}
						defaultValue={1}
						min={0}
						max={2}
						step={0.05}
						onChange={(v) => updateLayerRelight(selectedLayer.id, { intensity: v })}
						onCommit={() => commitHistory('Layer Relight', 'relight')}
						className="flex items-center gap-1.5 text-[10px]"
						labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
						readoutClassName="font-mono-num w-8 shrink-0 text-right"
					/>
					<StudioSlider
						label={t('roughness')}
						value={selectedLayer.relight?.roughness ?? activeDoc.relight.roughness}
						defaultValue={activeDoc.relight.roughness}
						displayOverride={
							selectedLayer.relight?.roughness !== undefined
								? selectedLayer.relight.roughness.toFixed(2)
								: 'auto'
						}
						min={0.04}
						max={1}
						step={0.02}
						onChange={(v) => updateLayerRelight(selectedLayer.id, { roughness: v })}
						onCommit={() => commitHistory('Layer Relight', 'relight')}
						className="flex items-center gap-1 text-[10px]"
						labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
						readoutClassName="font-mono-num text-ink-muted w-8 shrink-0 text-right"
						trailing={
							selectedLayer.relight?.roughness !== undefined ? (
								<button
									type="button"
									aria-label="Reset layer roughness"
									onClick={() =>
										updateLayerRelight(selectedLayer.id, { roughness: undefined }, true)
									}
									className="text-ink-muted hover:text-ink"
								>
									<X className="h-2.5 w-2.5" aria-hidden="true" />
								</button>
							) : undefined
						}
					/>
					<StudioSlider
						label={t('metallic')}
						value={selectedLayer.relight?.metallic ?? globalMetallic}
						defaultValue={globalMetallic}
						displayOverride={
							selectedLayer.relight?.metallic !== undefined
								? selectedLayer.relight.metallic.toFixed(2)
								: 'auto'
						}
						min={0}
						max={1}
						step={0.02}
						onChange={(v) => updateLayerRelight(selectedLayer.id, { metallic: v })}
						onCommit={() => commitHistory('Layer Relight', 'relight')}
						className="flex items-center gap-1 text-[10px]"
						labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
						readoutClassName="font-mono-num text-ink-muted w-8 shrink-0 text-right"
						trailing={
							selectedLayer.relight?.metallic !== undefined ? (
								<button
									type="button"
									aria-label="Reset layer metallic"
									onClick={() =>
										updateLayerRelight(selectedLayer.id, { metallic: undefined }, true)
									}
									className="text-ink-muted hover:text-ink"
								>
									<X className="h-2.5 w-2.5" aria-hidden="true" />
								</button>
							) : undefined
						}
					/>
				</div>
			)}

			{/* Multi-layer batch 3D map generation & zero-cost sharing */}
			{allRasterLayers.length >= 2 && (
				<div className="bg-surface border-border-subtle space-y-1.5 rounded border p-2 text-[10px]">
					<div className="flex items-center justify-between">
						<span className="text-ink-muted font-semibold uppercase">
							{t('multiLayerMapsTitle')}
						</span>
						<span className="font-mono-num text-ink-muted">
							{visibleRasterLayers.filter((l) => Boolean(l.perception.normalDataUrl)).length}/
							{visibleRasterLayers.length} N
						</span>
					</div>
					<div className="grid grid-cols-2 gap-1">
						<button
							type="button"
							disabled={Boolean(busyJob) || batchNormalsTargets.length === 0}
							title={
								batchNormalsTargets.length > 0
									? `~${formatUsd(singleMap1kCost * batchNormalsTargets.length)}`
									: 'All visible layers already have normals'
							}
							onClick={() =>
								void generatePerceptionMapsBatch(
									batchNormalsTargets.map((l) => l.id),
									'normals',
									'1K'
								)
							}
							className="bg-amber-soft text-amber flex items-center justify-center gap-1 rounded px-1.5 py-1 font-medium hover:opacity-90 disabled:opacity-40"
						>
							<Sparkles className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
							<span className="truncate">
								Normals ({batchNormalsTargets.length})
								{batchNormalsTargets.length > 0
									? ` · ${formatUsd(singleMap1kCost * batchNormalsTargets.length)}`
									: ''}
							</span>
						</button>
						<button
							type="button"
							disabled={Boolean(busyJob) || batchDepthTargets.length === 0}
							title={
								batchDepthTargets.length > 0
									? `~${formatUsd(singleMap1kCost * batchDepthTargets.length)}`
									: 'All visible layers already have depth'
							}
							onClick={() =>
								void generatePerceptionMapsBatch(
									batchDepthTargets.map((l) => l.id),
									'depth',
									'1K'
								)
							}
							className="bg-elevated hover:bg-hover flex items-center justify-center gap-1 rounded px-1.5 py-1 font-medium disabled:opacity-40"
						>
							<Sparkles className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
							<span className="truncate">
								Depth ({batchDepthTargets.length})
								{batchDepthTargets.length > 0
									? ` · ${formatUsd(singleMap1kCost * batchDepthTargets.length)}`
									: ''}
							</span>
						</button>
					</div>
					{mapDonor && mapShareTargets.length > 0 && (
						<button
							type="button"
							onClick={() =>
								copyPerceptionMaps(
									mapDonor.id,
									mapShareTargets.map((l) => l.id)
								)
							}
							className="border-border-subtle bg-elevated hover:bg-hover w-full truncate rounded border px-2 py-1 text-left font-medium"
							title={`Reuse "${mapDonor.name}" maps across ${mapShareTargets.length} layer(s) with no API calls`}
						>
							{mapShareTargets.every((l) => Boolean(l.perception.normalDataUrl))
								? t('resyncMaps')
								: 'Reuse'}{' '}
							“{mapDonor.name}” → {mapShareTargets.length}{' '}
							{selectedRasterLayers.length > 1 ? 'selected' : 'visible'} ($0)
						</button>
					)}
				</div>
			)}

			<DepthSliceGizmo
				layers={activeDoc.layers}
				selectedLayerId={activeDoc.selectedLayerId}
				lights={activeDoc.relight.lights}
				selectedLightId={selectedLightId}
				layerDepthSpread={layerDepthSpread}
				onSelectLight={(id) => setSelectedLightId(id)}
				onUpdateLightZ={(id, z) => updateLight(id, { z }, false)}
				onCommitLightZ={() => commitHistory('Move 3D Light Z', 'relight')}
			/>

			{/* Light rack */}
			<div className="border-border-subtle space-y-2 border-t pt-2">
				<div className="flex items-center justify-between">
					<span className="text-ink-muted text-[10px] font-semibold uppercase">
						Lights ({activeDoc.relight.lights.length}/6)
					</span>
					<button
						type="button"
						onClick={addLight}
						className="bg-surface border-border-subtle hover:bg-hover flex items-center gap-1 rounded border px-2 py-0.5 text-[11px]"
					>
						<Plus className="h-3 w-3" aria-hidden="true" />
						<span>{t('addLight')}</span>
					</button>
				</div>

				{activeDoc.relight.lights.map((l) => {
					const isSel = l.id === selectedLightId
					return (
						<div
							key={l.id}
							onClick={() => setSelectedLightId(l.id)}
							className={`space-y-1.5 rounded border p-2 ${
								isSel ? 'bg-accent-soft border-accent' : 'bg-surface border-border-subtle'
							}`}
						>
							<div className="flex items-center justify-between gap-1.5">
								<div className="flex items-center gap-1.5">
									<input
										id={`relight-light-en-${l.id}`}
										name={`lightEnabled_${l.id}`}
										aria-label={l.name}
										type="checkbox"
										checked={l.enabled}
										onChange={(e) => updateLight(l.id, { enabled: e.target.checked })}
									/>
									<SunMedium className="h-3 w-3" style={{ color: l.color }} aria-hidden="true" />
									<span className="font-medium">{l.name}</span>
								</div>
								<div className="flex items-center gap-1">
									<select
										id={`relight-light-kind-${l.id}`}
										name={`lightKind_${l.id}`}
										aria-label={`${l.name} kind`}
										value={l.kind}
										onChange={(e) =>
											updateLight(l.id, {
												kind: e.target.value as 'point' | 'directional' | 'rim'
											})
										}
										className="bg-panel border-border-subtle rounded border px-1 py-0.5 text-[10px]"
									>
										<option value="point">{t('optLightPoint')}</option>
										<option value="directional">{t('optLightDir')}</option>
										<option value="rim">{t('optLightRim')}</option>
									</select>
									<input
										id={`relight-light-color-${l.id}`}
										name={`lightColor_${l.id}`}
										aria-label={`${l.name} color`}
										type="color"
										value={l.color}
										onChange={(e) => updateLight(l.id, { color: e.target.value })}
										className="h-5 w-6 shrink-0 border-0 bg-transparent"
									/>
									<button
										type="button"
										title={t('duplicateLight')}
										aria-label={t('duplicateLight')}
										disabled={activeDoc.relight.lights.length >= 6}
										onClick={(e) => {
											e.stopPropagation()
											duplicateLight(l.id)
										}}
										className="text-ink-muted hover:text-ink p-0.5 disabled:opacity-35"
									>
										<Copy className="h-3 w-3" aria-hidden="true" />
									</button>
									<button
										type="button"
										aria-label={t('delete')}
										onClick={(e) => {
											e.stopPropagation()
											removeLight(l.id)
										}}
										className="text-danger p-0.5"
									>
										<Trash2 className="h-3 w-3" aria-hidden="true" />
									</button>
								</div>
							</div>
							<div className="flex flex-wrap items-center gap-1 pt-0.5">
								{KELVIN_GEL_SWATCHES.map((sw) => (
									<button
										key={sw.label}
										type="button"
										title={`${sw.label} (${sw.hex})`}
										onClick={(e) => {
											e.stopPropagation()
											updateLight(l.id, { color: sw.hex }, true)
										}}
										style={{ backgroundColor: sw.hex }}
										className={`h-3.5 w-3.5 rounded-full border transition-transform hover:scale-110 ${
											l.color.toLowerCase() === sw.hex.toLowerCase()
												? 'border-accent ring-accent ring-1'
												: 'border-border-strong'
										}`}
									/>
								))}
							</div>
							{activeDoc.layers.length > 1 && (
								<div className="flex flex-wrap items-center gap-1 text-[9.5px]">
									<span className="text-ink-faint">{t('lightLinkLabel')}:</span>
									<button
										type="button"
										onClick={(e) => {
											e.stopPropagation()
											updateLight(l.id, { affectedLayerIds: undefined }, true)
										}}
										className={`rounded px-1 py-0.5 ${
											!l.affectedLayerIds || l.affectedLayerIds.length === 0
												? 'bg-accent text-on-accent font-semibold'
												: 'bg-elevated text-ink-muted hover:text-ink'
										}`}
									>
										{t('lightLinkAll')}
									</button>
									{activeDoc.layers.map((lay) => {
										const linked = l.affectedLayerIds?.includes(lay.id) ?? false
										return (
											<button
												key={lay.id}
												type="button"
												onClick={(e) => {
													e.stopPropagation()
													const cur = l.affectedLayerIds ?? []
													const next = linked ? cur.filter((id) => id !== lay.id) : [...cur, lay.id]
													updateLight(
														l.id,
														{ affectedLayerIds: next.length > 0 ? next : undefined },
														true
													)
												}}
												className={`max-w-[74px] truncate rounded px-1 py-0.5 ${
													linked
														? 'bg-accent text-on-accent font-semibold'
														: 'bg-elevated text-ink-muted hover:text-ink'
												}`}
											>
												{lay.name}
											</button>
										)
									})}
								</div>
							)}
							<div className="grid grid-cols-3 gap-1.5 text-[10px]">
								<StudioSlider
									label="Int"
									value={l.intensity}
									defaultValue={1.8}
									min={0}
									max={3}
									step={0.05}
									decimals={1}
									onChange={(v) => updateLight(l.id, { intensity: v })}
									onCommit={() => commitHistory('Light Intensity', 'relight')}
									className="flex items-center gap-1 text-[10px]"
									labelClassName="text-ink-muted shrink-0"
									readoutClassName="font-mono-num w-6 text-right"
								/>
								<StudioSlider
									label="Z"
									title={`Light Z: ${l.z.toFixed(2)}`}
									value={l.z}
									defaultValue={0.5}
									min={0}
									max={1.6}
									step={0.01}
									onChange={(v) => updateLight(l.id, { z: v })}
									onCommit={() => commitHistory('Move 3D Light Z', 'relight')}
									className="flex items-center gap-1 text-[10px]"
									labelClassName="text-ink-muted shrink-0"
									readoutClassName="font-mono-num w-7 text-right"
								/>
								<StudioSlider
									label="Spec"
									value={l.specular}
									defaultValue={1}
									min={0}
									max={2}
									step={0.05}
									decimals={1}
									onChange={(v) => updateLight(l.id, { specular: v })}
									onCommit={() => commitHistory('Light Specular', 'relight')}
									className="flex items-center gap-1 text-[10px]"
									labelClassName="text-ink-muted shrink-0"
									readoutClassName="font-mono-num w-6 text-right"
								/>
							</div>
						</div>
					)
				})}
			</div>

			{/* AI Render Polish */}
			<div className="border-border-subtle border-t pt-2">
				<button
					type="button"
					disabled={Boolean(busyJob)}
					title={t('renderPolishHint')}
					onClick={async () => {
						const comp = getActiveCompositor()
						if (!comp) return
						const relitUrl = await comp.exportCanvasDataUrl(activeDoc, false)
						const unlitUrl = await comp.exportCanvasDataUrl(
							{ ...activeDoc, relight: { ...activeDoc.relight, enabled: false } },
							false
						)
						void runRelightPolish(relitUrl, '1K', unlitUrl)
					}}
					className="ds-btn ds-btn-secondary h-7 w-full text-[11px] disabled:opacity-40"
				>
					<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
					<span>{t('renderPolish')}</span>
					<span className="font-mono-num text-ink-muted text-[10px]">
						(~
						{formatUsd(
							estimateRequestCost({
								resolution: '1K',
								layerCount: 1,
								effort: 'high',
								webSearch: false,
								promptChars: 540
							})
						)}
						)
					</span>
				</button>
			</div>

			{/* Depth FX: Bokeh DoF, Atmospheric Fog */}
			<div className="border-border-subtle space-y-2 border-t pt-2 text-[11px]">
				<h3 className="text-ink-muted text-[10px] font-semibold uppercase">{t('depthFxTitle')}</h3>
				<label htmlFor="relight-dof-enabled" className="flex items-center justify-between">
					<span>{t('dofEnabled')}</span>
					<input
						id="relight-dof-enabled"
						name="relightDofEnabled"
						type="checkbox"
						checked={activeDoc.depthFx.dofEnabled}
						onChange={(e) => updateDepthFx({ dofEnabled: e.target.checked }, true)}
					/>
				</label>
				{activeDoc.depthFx.dofEnabled && (
					<>
						<StudioSlider
							label={t('focusDepth')}
							value={activeDoc.depthFx.focusDepth}
							defaultValue={0.5}
							min={0}
							max={1}
							step={0.01}
							onChange={(v) => updateDepthFx({ focusDepth: v })}
							onCommit={() => commitHistory('Depth Focus', 'relight')}
							readoutClassName="font-mono-num w-8 text-right"
							trailing={
								<button
									type="button"
									aria-pressed={pickingFocus}
									title={t('pickFocusHint')}
									onClick={() => setPickingFocus(!pickingFocus)}
									className={`ds-btn h-5 px-1.5 text-[10px] ${
										pickingFocus ? 'ds-btn-primary' : 'ds-btn-secondary'
									}`}
								>
									<Crosshair className="h-2.5 w-2.5" aria-hidden="true" />
									<span>{t('pickFocus')}</span>
								</button>
							}
						/>
						<StudioSlider
							label={t('maxBlur')}
							value={activeDoc.depthFx.maxBlurPx}
							defaultValue={12}
							min={1}
							max={28}
							step={1}
							decimals={0}
							unit="px"
							onChange={(v) => updateDepthFx({ maxBlurPx: v })}
							onCommit={() => commitHistory('Depth Blur', 'relight')}
							readoutClassName="font-mono-num w-9 text-right"
						/>
					</>
				)}

				<label htmlFor="relight-fog-enabled" className="flex items-center justify-between">
					<span>{t('fogEnabled')}</span>
					<input
						id="relight-fog-enabled"
						name="relightFogEnabled"
						type="checkbox"
						checked={activeDoc.depthFx.fogEnabled}
						onChange={(e) => updateDepthFx({ fogEnabled: e.target.checked }, true)}
					/>
				</label>
				{activeDoc.depthFx.fogEnabled && (
					<StudioSlider
						label={t('fogDensity')}
						value={activeDoc.depthFx.fogDensity}
						defaultValue={0.25}
						min={0}
						max={1}
						step={0.02}
						onChange={(v) => updateDepthFx({ fogDensity: v })}
						onCommit={() => commitHistory('Depth Fog', 'relight')}
						readoutClassName="font-mono-num w-8 text-right"
						trailing={
							<input
								id="relight-fog-color"
								name="relightFogColor"
								aria-label={t('fogEnabled')}
								type="color"
								value={activeDoc.depthFx.fogColor}
								onChange={(e) => updateDepthFx({ fogColor: e.target.value })}
								onBlur={() => commitHistory('Fog Color', 'relight')}
								className="h-5 w-6 shrink-0 border-0 bg-transparent"
							/>
						}
					/>
				)}
			</div>
		</div>
	)
}
