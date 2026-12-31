// Pixel Pencil (N) Top Tool Options Strip
// ---------------------------------------
// Description: Compact 32px-bar controls for integer 1px/2px pixel-art drawing,
// Aseprite L-corner pixel-perfect filtering, frame-aware X-mirror, grid toggle,
// Style Bible ramp swatches, live Sprite Forge return pill, and $0 4f idle strip.

import { ArrowLeft, Check, Pin, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { DOMAIN_PROFILES } from '../../../lib/domainProfiles'
import { DEFAULT_COZY_16_STYLE_BIBLE } from '../../../lib/oklabPalette'
import { WORLD_CATALOG_BY_ID } from '../../../lib/spriteCatalog'
import { decodeForgeLinkId, useSpriteWorldStore } from '../../../store/spriteWorldStore'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { useTr } from '../../../lib/i18n'

export function PixelPencilOptions() {
	const tr = useTr()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const brushColor = useStudioStore((s) => s.brushColor)
	const pixelPencilSize = useStudioStore((s) => s.pixelPencilSize)
	const pixelPerfectMode = useStudioStore((s) => s.pixelPerfectMode)
	const pixelMirrorX = useStudioStore((s) => s.pixelMirrorX)
	const pixelGridVisible = useStudioStore((s) => s.pixelGridVisible)

	const setBrush = useStudioStore((s) => s.setBrush)
	const setPixelPencilOptions = useStudioStore((s) => s.setPixelPencilOptions)
	const setDocumentPixelArtMode = useStudioStore((s) => s.setDocumentPixelArtMode)
	const setWorkspaceMode = useStudioStore((s) => s.setWorkspaceMode)
	const setGenerateStageMode = useStudioStore((s) => s.setGenerateStageMode)
	const synthesizeLayerIdleStrip = useStudioStore((s) => s.synthesizeLayerIdleStrip)

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const linkedCardId = selectedLayer?.pixelSpec?.spriteForgeCardId
	const linkedInfo = linkedCardId ? decodeForgeLinkId(linkedCardId) : null
	const linkedItem = linkedInfo ? (WORLD_CATALOG_BY_ID[linkedInfo.itemId] ?? null) : null
	const linkedState = useSpriteWorldStore((s) =>
		linkedInfo ? (s.assetStates[linkedInfo.itemId] ?? null) : null
	)
	const spriteEditSession = useSpriteWorldStore((s) => s.spriteEditSession)
	const commitSpriteEditSession = useSpriteWorldStore((s) => s.commitSpriteEditSession)
	const discardSpriteEditSession = useSpriteWorldStore((s) => s.discardSpriteEditSession)
	const selectWorldAsset = useSpriteWorldStore((s) => s.selectAsset)
	const isIsolatedSpriteEdit = Boolean(
		spriteEditSession && spriteEditSession.docId === activeDoc.id
	)

	const profile = DOMAIN_PROFILES[activeDoc.domainProfile ?? 'freeform'] ?? DOMAIN_PROFILES.freeform
	const bible = activeDoc.styleBible ?? profile.defaultStyleBible ?? DEFAULT_COZY_16_STYLE_BIBLE
	const ramps = bible.paletteRamps
	const [rampIdx, setRampIdx] = useState(0)
	const safeRampIdx = rampIdx < ramps.length ? rampIdx : 0
	const activeRamp = ramps[safeRampIdx] ?? null

	return (
		<div className="flex items-center gap-2 text-[11px] whitespace-nowrap">
			{isIsolatedSpriteEdit && spriteEditSession ? (
				<>
					<button
						type="button"
						onClick={() => void commitSpriteEditSession()}
						title={`Apply edits to "${spriteEditSession.label}" and return to Sprite Forge (Ctrl+Enter)`}
						className="ds-btn ds-btn-primary h-5 gap-1 px-2 text-[10.5px]"
					>
						<Check className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Validate')}</span>
					</button>
					<button
						type="button"
						onClick={() => discardSpriteEditSession()}
						title={`Discard edits to "${spriteEditSession.label}" and return to Sprite Forge`}
						className="ds-btn ds-btn-secondary h-5 gap-1 px-1.5 text-[10.5px]"
					>
						<X className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Discard')}</span>
					</button>
					<span className="bg-border-subtle h-3.5 w-px shrink-0" aria-hidden="true" />
				</>
			) : (
				linkedItem &&
				linkedInfo && (
					<>
						<button
							type="button"
							onClick={() => {
								selectWorldAsset(linkedInfo.itemId, linkedInfo.subId)
								setWorkspaceMode('generate')
								setGenerateStageMode('pixel')
							}}
							title={`Return to Sprite Forge — pixel edits on "${linkedItem.label}" sync live${linkedState?.pinnedAnchor || linkedItem.isHero ? ' to this Anchor' : ''}`}
							className="bg-accent-soft text-accent-ink hover:bg-accent/25 flex h-5 items-center gap-1 rounded px-2 text-[10.5px] font-medium transition-colors"
						>
							<ArrowLeft className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Sprite Forge')}</span>
							{(linkedState?.pinnedAnchor || linkedItem.isHero) && (
								<Pin className="h-2.5 w-2.5 shrink-0 opacity-85" aria-hidden="true" />
							)}
						</button>
						<span className="bg-border-subtle h-3.5 w-px shrink-0" aria-hidden="true" />
					</>
				)
			)}

			<div className="ds-segmented">
				{([1, 2] as const).map((sz) => (
					<button
						key={sz}
						type="button"
						aria-pressed={pixelPencilSize === sz}
						title={sz === 1 ? tr('1×1 integer pixel nib') : tr('2×2 integer pixel block')}
						onClick={() => setPixelPencilOptions({ size: sz })}
						className="ds-segmented-btn font-mono-num h-5 px-2 text-[10.5px]"
					>
						{sz}px
					</button>
				))}
			</div>

			<label
				className="flex cursor-pointer items-center gap-1"
				title={tr('Strip 90° L-corner doubles on 1px diagonal strokes (Aseprite pixel-perfect)')}
			>
				<input
					id="px-opt-perfect"
					name="pixelPerfect"
					type="checkbox"
					checked={pixelPerfectMode}
					onChange={(e) => setPixelPencilOptions({ pixelPerfect: e.target.checked })}
				/>
				<span>{tr('Pixel-Perfect')}</span>
			</label>

			<label
				className="flex cursor-pointer items-center gap-1"
				title={tr('Horizontal symmetry across canvas (or per-frame on sprite strips)')}
			>
				<input
					id="px-opt-mirror"
					name="pixelMirrorX"
					type="checkbox"
					checked={pixelMirrorX}
					onChange={(e) => setPixelPencilOptions({ mirrorX: e.target.checked })}
				/>
				<span>{tr('Mirror-X')}</span>
			</label>

			<label
				className="flex cursor-pointer items-center gap-1"
				title={tr('Show 1px integer grid & sprite frame dividers when zoomed in')}
			>
				<input
					id="px-opt-grid"
					name="pixelGrid"
					type="checkbox"
					checked={pixelGridVisible}
					onChange={(e) => {
						setPixelPencilOptions({ gridVisible: e.target.checked })
						if (e.target.checked && !activeDoc.pixelArtMode) {
							setDocumentPixelArtMode(true)
						}
					}}
				/>
				<span>{tr('Grid')}</span>
			</label>

			<span className="bg-border-subtle h-3.5 w-px shrink-0" aria-hidden="true" />

			<input
				id="px-opt-color"
				name="pixelColor"
				type="color"
				aria-label={tr('Pixel Pencil color')}
				value={brushColor}
				onChange={(e) => setBrush({ color: e.target.value })}
				className="h-5 w-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
			/>

			{ramps.length > 0 && activeRamp && (
				<div className="flex items-center gap-1">
					<select
						id="px-opt-ramp"
						name="pixelPaletteRamp"
						aria-label={tr('Style Bible palette ramp')}
						value={safeRampIdx}
						onChange={(e) => setRampIdx(Number(e.target.value))}
						className="bg-panel border-border-subtle text-ink-muted h-5 rounded border px-1 text-[10px]"
					>
						{ramps.map((r, i) => (
							<option key={`${r.name}-${i}`} value={i}>
								{r.name}
							</option>
						))}
					</select>
					<div className="flex items-center gap-0.5">
						{activeRamp.colors.map((hex, i) => (
							<button
								key={`${hex}-${i}`}
								type="button"
								aria-label={`${activeRamp.name} tone ${i + 1} (${hex})`}
								title={`${activeRamp.name} #${i + 1} · ${hex.toUpperCase()}`}
								onClick={() => setBrush({ color: hex })}
								style={{ backgroundColor: hex }}
								className={`h-4 w-4 rounded-[2px] border ${
									brushColor.toLowerCase() === hex.toLowerCase()
										? 'border-border-strong ring-border-strong ring-1'
										: 'border-black/25'
								}`}
							/>
						))}
					</div>
				</div>
			)}

			{selectedLayer?.kind === 'raster' && !selectedLayer.locked && (
				<>
					<span className="bg-border-subtle h-3.5 w-px shrink-0" aria-hidden="true" />
					<button
						type="button"
						title={tr('Synthesize a 4-frame idle breathing animation strip ($0)')}
						onClick={() => void synthesizeLayerIdleStrip(selectedLayer.id)}
						className="border-border-subtle bg-panel hover:bg-hover flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium"
					>
						<Sparkles className="text-accent h-2.5 w-2.5" aria-hidden="true" />
						<span>{tr('4f Idle ($0)')}</span>
					</button>
				</>
			)}
		</div>
	)
}
