// Pixel Pencil (N) Top Tool Options Strip
// ---------------------------------------
// Description: Compact 32px-bar controls for integer 1px/2px pixel-art drawing,
// Aseprite L-corner pixel-perfect filtering, frame-aware X-mirror, grid toggle, and $0 4f idle strip.

import { Sparkles } from 'lucide-react'
import { DOMAIN_PROFILES } from '../../../lib/domainProfiles'
import { DEFAULT_COZY_16_STYLE_BIBLE } from '../../../lib/oklabPalette'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'

export function PixelPencilOptions() {
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const brushColor = useStudioStore((s) => s.brushColor)
	const pixelPencilSize = useStudioStore((s) => s.pixelPencilSize)
	const pixelPerfectMode = useStudioStore((s) => s.pixelPerfectMode)
	const pixelMirrorX = useStudioStore((s) => s.pixelMirrorX)
	const pixelGridVisible = useStudioStore((s) => s.pixelGridVisible)

	const setBrush = useStudioStore((s) => s.setBrush)
	const setPixelPencilOptions = useStudioStore((s) => s.setPixelPencilOptions)
	const setDocumentPixelArtMode = useStudioStore((s) => s.setDocumentPixelArtMode)
	const synthesizeLayerIdleStrip = useStudioStore((s) => s.synthesizeLayerIdleStrip)

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const profile = DOMAIN_PROFILES[activeDoc.domainProfile ?? 'freeform'] ?? DOMAIN_PROFILES.freeform
	const bible = activeDoc.styleBible ?? profile.defaultStyleBible ?? DEFAULT_COZY_16_STYLE_BIBLE
	const quickSwatches = bible.paletteRamps
		.slice(0, 2)
		.flatMap((r) => r.colors)
		.slice(0, 10)

	return (
		<div className="flex items-center gap-2 text-[11px] whitespace-nowrap">
			<div className="ds-segmented">
				{([1, 2] as const).map((sz) => (
					<button
						key={sz}
						type="button"
						aria-pressed={pixelPencilSize === sz}
						title={sz === 1 ? '1×1 integer pixel nib' : '2×2 integer pixel block'}
						onClick={() => setPixelPencilOptions({ size: sz })}
						className="ds-segmented-btn font-mono-num h-5 px-2 text-[10.5px]"
					>
						{sz}px
					</button>
				))}
			</div>

			<label
				className="flex cursor-pointer items-center gap-1"
				title="Strip 90° L-corner doubles on 1px diagonal strokes (Aseprite pixel-perfect)"
			>
				<input
					type="checkbox"
					checked={pixelPerfectMode}
					onChange={(e) => setPixelPencilOptions({ pixelPerfect: e.target.checked })}
				/>
				<span>Pixel-Perfect</span>
			</label>

			<label
				className="flex cursor-pointer items-center gap-1"
				title="Horizontal symmetry across canvas (or per-frame on sprite strips)"
			>
				<input
					type="checkbox"
					checked={pixelMirrorX}
					onChange={(e) => setPixelPencilOptions({ mirrorX: e.target.checked })}
				/>
				<span>Mirror-X</span>
			</label>

			<label
				className="flex cursor-pointer items-center gap-1"
				title="Show 1px integer grid & sprite frame dividers when zoomed in"
			>
				<input
					type="checkbox"
					checked={pixelGridVisible}
					onChange={(e) => {
						setPixelPencilOptions({ gridVisible: e.target.checked })
						if (e.target.checked && !activeDoc.pixelArtMode) {
							setDocumentPixelArtMode(true)
						}
					}}
				/>
				<span>Grid</span>
			</label>

			<span className="bg-border-subtle h-3.5 w-px shrink-0" aria-hidden="true" />

			<input
				type="color"
				aria-label="Pixel Pencil color"
				value={brushColor}
				onChange={(e) => setBrush({ color: e.target.value })}
				className="h-5 w-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
			/>

			{quickSwatches.length > 0 && (
				<div className="flex items-center gap-0.5">
					{quickSwatches.map((hex, i) => (
						<button
							key={`${hex}-${i}`}
							type="button"
							aria-label={`Swatch ${hex}`}
							title={hex.toUpperCase()}
							onClick={() => setBrush({ color: hex })}
							style={{ backgroundColor: hex }}
							className={`h-3.5 w-3.5 rounded-[2px] border ${
								brushColor.toLowerCase() === hex.toLowerCase()
									? 'border-accent ring-accent ring-1'
									: 'border-black/20'
							}`}
						/>
					))}
				</div>
			)}

			{selectedLayer?.kind === 'raster' && !selectedLayer.locked && (
				<>
					<span className="bg-border-subtle h-3.5 w-px shrink-0" aria-hidden="true" />
					<button
						type="button"
						title="Synthesize a 4-frame idle breathing animation strip ($0)"
						onClick={() => void synthesizeLayerIdleStrip(selectedLayer.id)}
						className="border-border-subtle bg-panel hover:bg-hover flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium"
					>
						<Sparkles className="text-accent h-2.5 w-2.5" aria-hidden="true" />
						<span>4f Idle ($0)</span>
					</button>
				</>
			)}
		</div>
	)
}
