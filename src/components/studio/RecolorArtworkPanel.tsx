// Non-Blocking Floating Interactive Recolor Artwork Panel
// -------------------------------------------------------
// Description: Draggable Atelier glass panel with a live interactive Color Harmony Wheel,
// Harmony-Lock rotation, Saturation/Brightness shifts, Brand Kit mapping, and single-step
// Ctrl+Z commit / instant Cancel revert.

import { GripHorizontal, Link2, RotateCcw, Unlink2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { hexToHsb } from '../../lib/colorMath'
import { normalizeSelectedIds } from '../../lib/layerSelection'
import type { Layer } from '../../lib/types'
import {
	buildRecolorMap,
	extractVectorPaletteFromLayers,
	isVectorCapableLayer,
	type ExtractedPaletteColor
} from '../../lib/vector'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { StudioSlider } from './StudioSlider'
import { useTr } from '../../lib/i18n'

export function RecolorArtworkPanel() {
	const tr = useTr()
	const open = useStudioStore((s) => s.recolorDialogOpen)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const rawSelectedIds = useStudioStore((s) => s.selectedLayerIds)
	const setRecolorDialogOpen = useStudioStore((s) => s.setRecolorDialogOpen)
	const recolorVectorLayers = useStudioStore((s) => s.recolorVectorLayers)
	const updateLayersBatch = useStudioStore((s) => s.updateLayersBatch)

	const [hueDelta, setHueDelta] = useState(0)
	const [satDelta, setSatDelta] = useState(0)
	const [brightDelta, setBrightDelta] = useState(0)
	const [linkHarmony, setLinkHarmony] = useState(true)
	const [overrides, setOverrides] = useState<Record<string, string>>({})
	const [offset, setOffset] = useState({ dx: 0, dy: 0 })

	const dragRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null)
	const wheelRef = useRef<SVGSVGElement | null>(null)
	const wheelDragRef = useRef<{ startAngle: number; startHueDelta: number } | null>(null)
	const snapshotRef = useRef<{
		targetIds: string[]
		origLayers: Record<string, Layer>
		palette: ExtractedPaletteColor[]
	} | null>(null)

	// Capture initial vector layers & palette whenever panel opens
	useEffect(() => {
		if (!open) {
			snapshotRef.current = null
			return
		}
		const doc = getActiveDocument(useStudioStore.getState())
		const selIds = normalizeSelectedIds(
			doc.layers.map((l) => l.id),
			useStudioStore.getState().selectedLayerIds,
			doc.selectedLayerId
		)
		const selectedVecIds = selIds.filter((id) => {
			const l = doc.layers.find((it) => it.id === id)
			return Boolean(l && !l.locked && isVectorCapableLayer(l, doc.brandKit))
		})
		const targetIds =
			selectedVecIds.length > 0
				? selectedVecIds
				: doc.layers
						.filter((l) => !l.locked && isVectorCapableLayer(l, doc.brandKit))
						.map((l) => l.id)
		const origLayers: Record<string, Layer> = {}
		for (const id of targetIds) {
			const l = doc.layers.find((it) => it.id === id)
			if (l) origLayers[id] = structuredClone(l)
		}
		const palette = extractVectorPaletteFromLayers(Object.values(origLayers))
		snapshotRef.current = { targetIds, origLayers, palette }
		setHueDelta(0)
		setSatDelta(0)
		setBrightDelta(0)
		setOverrides({})
		setLinkHarmony(true)
	}, [open])

	const palette = snapshotRef.current?.palette ?? []

	const colorMap = useMemo(
		() =>
			buildRecolorMap(palette, {
				hueDeltaDeg: hueDelta,
				satDeltaPct: satDelta,
				brightDeltaPct: brightDelta,
				overrides
			}),
		[palette, hueDelta, satDelta, brightDelta, overrides]
	)

	// Live non-committing preview onto canvas whenever controls move
	useEffect(() => {
		if (!open || !snapshotRef.current) return
		const snap = snapshotRef.current
		if (snap.targetIds.length === 0) return
		// Restore original colors first so deltas never compound iteratively!
		const restorePatches: Record<string, Partial<Layer>> = {}
		for (const id of snap.targetIds) {
			const orig = snap.origLayers[id]
			if (orig) {
				restorePatches[id] = {
					shapeSpec: orig.shapeSpec ? structuredClone(orig.shapeSpec) : undefined,
					vectorScene: orig.vectorScene ? structuredClone(orig.vectorScene) : undefined,
					svgMarkup: orig.svgMarkup,
					srcDataUrl: orig.srcDataUrl
				}
			}
		}
		updateLayersBatch(restorePatches, false)
		recolorVectorLayers(snap.targetIds, colorMap, false)
	}, [open, colorMap, recolorVectorLayers, updateLayersBatch])

	if (!open) return null

	const handleCancel = () => {
		const snap = snapshotRef.current
		if (snap && snap.targetIds.length > 0) {
			const restorePatches: Record<string, Partial<Layer>> = {}
			for (const id of snap.targetIds) {
				const orig = snap.origLayers[id]
				if (orig) {
					restorePatches[id] = {
						shapeSpec: orig.shapeSpec ? structuredClone(orig.shapeSpec) : undefined,
						vectorScene: orig.vectorScene ? structuredClone(orig.vectorScene) : undefined,
						svgMarkup: orig.svgMarkup,
						srcDataUrl: orig.srcDataUrl
					}
				}
			}
			updateLayersBatch(restorePatches, false)
		}
		setRecolorDialogOpen(false)
	}

	const handleOk = () => {
		const snap = snapshotRef.current
		if (snap && snap.targetIds.length > 0) {
			// Restore originals and commit once cleanly so Ctrl+Z reverts the entire recolor!
			const restorePatches: Record<string, Partial<Layer>> = {}
			for (const id of snap.targetIds) {
				const orig = snap.origLayers[id]
				if (orig) {
					restorePatches[id] = {
						shapeSpec: orig.shapeSpec ? structuredClone(orig.shapeSpec) : undefined,
						vectorScene: orig.vectorScene ? structuredClone(orig.vectorScene) : undefined,
						svgMarkup: orig.svgMarkup,
						srcDataUrl: orig.srcDataUrl
					}
				}
			}
			updateLayersBatch(restorePatches, false)
			recolorVectorLayers(snap.targetIds, colorMap, true)
		}
		setRecolorDialogOpen(false)
	}

	const handleReset = () => {
		setHueDelta(0)
		setSatDelta(0)
		setBrightDelta(0)
		setOverrides({})
	}

	const mapToBrandKit = () => {
		const swatches = activeDoc.brandKit.swatches
		if (swatches.length === 0 || palette.length === 0) return
		const nextOverrides: Record<string, string> = {}
		palette.forEach((p, idx) => {
			const sw = swatches[idx % swatches.length]!
			nextOverrides[p.hex.toLowerCase()] = sw.hex.toLowerCase()
		})
		setOverrides(nextOverrides)
	}

	const wheelSize = 148
	const center = wheelSize * 0.5
	const wheelR = 62

	const onWheelPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
		if (!linkHarmony) return
		const rect = e.currentTarget.getBoundingClientRect()
		const ang =
			(Math.atan2(e.clientY - rect.top - center, e.clientX - rect.left - center) * 180) / Math.PI
		e.currentTarget.setPointerCapture(e.pointerId)
		wheelDragRef.current = { startAngle: ang, startHueDelta: hueDelta }
	}

	const onWheelPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
		if (!wheelDragRef.current) return
		const rect = e.currentTarget.getBoundingClientRect()
		const ang =
			(Math.atan2(e.clientY - rect.top - center, e.clientX - rect.left - center) * 180) / Math.PI
		let delta = wheelDragRef.current.startHueDelta + (ang - wheelDragRef.current.startAngle)
		while (delta > 180) delta -= 360
		while (delta < -180) delta += 360
		setHueDelta(Math.round(delta))
	}

	const onWheelPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
		if (!wheelDragRef.current) return
		if (e.currentTarget.hasPointerCapture(e.pointerId)) {
			e.currentTarget.releasePointerCapture(e.pointerId)
		}
		wheelDragRef.current = null
	}

	return (
		<div
			role="region"
			aria-label={tr('Recolor Artwork')}
			style={{ transform: `translate(${offset.dx}px, ${offset.dy}px)` }}
			className="floating-panel border-border-strong fixed top-20 right-[304px] z-40 flex w-[284px] flex-col overflow-hidden rounded-lg border text-[11px] shadow-xl select-none"
		>
			{/* Draggable Header */}
			<div
				onPointerDown={(e) => {
					if ((e.target as HTMLElement).closest('button')) return
					e.currentTarget.setPointerCapture(e.pointerId)
					dragRef.current = { sx: e.clientX, sy: e.clientY, ox: offset.dx, oy: offset.dy }
				}}
				onPointerMove={(e) => {
					if (!dragRef.current) return
					setOffset({
						dx: dragRef.current.ox + (e.clientX - dragRef.current.sx),
						dy: dragRef.current.oy + (e.clientY - dragRef.current.sy)
					})
				}}
				onPointerUp={() => {
					dragRef.current = null
				}}
				className="bg-toolbar border-border-subtle flex cursor-grab items-center justify-between border-b px-2.5 py-1.5 active:cursor-grabbing"
			>
				<div className="flex items-center gap-1.5">
					<GripHorizontal className="text-ink-faint h-3.5 w-3.5" aria-hidden="true" />
					<span className="text-ink font-semibold">{tr('Recolor Artwork')}</span>
					<span className="font-mono-num text-ink-faint text-[9.5px]">
						{palette.length}c · {rawSelectedIds.length > 0 ? tr('Sel') : tr('All')}
					</span>
				</div>
				<button
					type="button"
					aria-label={tr('Close Recolor Artwork')}
					onClick={handleCancel}
					className="text-ink-muted hover:bg-hover hover:text-ink rounded p-0.5"
				>
					<X className="h-3.5 w-3.5" aria-hidden="true" />
				</button>
			</div>

			<div className="space-y-2.5 p-2.5">
				{/* Interactive Color Harmony Wheel */}
				<div className="flex flex-col items-center gap-1.5">
					<div className="relative flex items-center justify-center">
						<div
							style={{
								width: wheelR * 2,
								height: wheelR * 2,
								background:
									'conic-gradient(from 90deg, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)'
							}}
							className="border-border-strong pointer-events-none absolute rounded-full border opacity-85"
						/>
						<div
							style={{ width: wheelR * 2 - 22, height: wheelR * 2 - 22 }}
							className="bg-panel pointer-events-none absolute rounded-full opacity-85"
						/>
						<svg
							ref={wheelRef}
							width={wheelSize}
							height={wheelSize}
							onPointerDown={onWheelPointerDown}
							onPointerMove={onWheelPointerMove}
							onPointerUp={onWheelPointerUp}
							className="relative z-10 cursor-grab touch-none active:cursor-grabbing"
						>
							<circle cx={center} cy={center} r={3} fill="var(--ds-text-muted)" opacity={0.5} />
							{palette.slice(0, 12).map((item) => {
								const mapped = colorMap[item.hex.toLowerCase()] ?? item.hex
								const hsb = hexToHsb(mapped)
								const rad = (hsb.h * Math.PI) / 180
								const r = Math.max(12, (hsb.s / 100) * (wheelR - 6))
								const x = center + Math.cos(rad) * r
								const y = center + Math.sin(rad) * r
								return (
									<g key={item.hex}>
										<line
											x1={center}
											y1={center}
											x2={x}
											y2={y}
											stroke="var(--ds-text-primary)"
											strokeOpacity={0.35}
											strokeWidth={1.2}
										/>
										<circle cx={x} cy={y} r={6} fill={mapped} stroke="#ffffff" strokeWidth={1.8} />
									</g>
								)
							})}
						</svg>
					</div>

					<div className="flex w-full items-center justify-between gap-1.5">
						<button
							type="button"
							aria-pressed={linkHarmony}
							onClick={() => setLinkHarmony((v) => !v)}
							className={`flex h-6 items-center gap-1 rounded border px-2 text-[10px] font-medium ${
								linkHarmony
									? 'bg-accent-soft text-accent border-transparent'
									: 'border-border-subtle bg-panel hover:bg-hover text-ink-muted'
							}`}
						>
							{linkHarmony ? (
								<Link2 className="h-3 w-3" aria-hidden="true" />
							) : (
								<Unlink2 className="h-3 w-3" aria-hidden="true" />
							)}
							<span>{tr('Link Harmony')}</span>
						</button>
						{activeDoc.brandKit.swatches.length > 0 && (
							<button
								type="button"
								onClick={mapToBrandKit}
								className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-2 text-[10px]"
							>
								{tr('Map Brand Kit')}
							</button>
						)}
						<button
							type="button"
							title={tr('Reset colors')}
							aria-label={tr('Reset recolor')}
							onClick={handleReset}
							className="border-border-subtle bg-panel hover:bg-hover flex h-6 w-6 items-center justify-center rounded border"
						>
							<RotateCcw className="h-3 w-3" aria-hidden="true" />
						</button>
					</div>
				</div>

				{/* Precision HSB Rotation Sliders */}
				<div className="space-y-1">
					<StudioSlider
						label="Hue"
						value={hueDelta}
						defaultValue={0}
						min={-180}
						max={180}
						step={1}
						decimals={0}
						unit="°"
						labelClassName="text-ink-muted w-[68px] shrink-0"
						readoutClassName="font-mono-num w-9 shrink-0 text-right"
						onChange={setHueDelta}
					/>
					<StudioSlider
						label="Saturation"
						value={satDelta}
						defaultValue={0}
						min={-100}
						max={100}
						step={1}
						decimals={0}
						unit="%"
						labelClassName="text-ink-muted w-[68px] shrink-0"
						readoutClassName="font-mono-num w-9 shrink-0 text-right"
						onChange={setSatDelta}
					/>
					<StudioSlider
						label="Brightness"
						value={brightDelta}
						defaultValue={0}
						min={-60}
						max={60}
						step={1}
						decimals={0}
						unit="%"
						labelClassName="text-ink-muted w-[68px] shrink-0"
						readoutClassName="font-mono-num w-9 shrink-0 text-right"
						onChange={setBrightDelta}
					/>
				</div>

				{/* Individual Color Mapping Swatches */}
				{palette.length > 0 && (
					<div className="border-border-subtle max-h-28 space-y-1 overflow-y-auto border-t pt-2">
						{palette.slice(0, 10).map((item) => {
							const srcKey = item.hex.toLowerCase()
							const dst = colorMap[srcKey] ?? srcKey
							return (
								<div key={srcKey} className="flex items-center justify-between gap-2 text-[10px]">
									<div className="flex items-center gap-1.5">
										<span
											style={{ backgroundColor: srcKey }}
											className="border-border-strong h-4 w-5 rounded-[2px] border"
										/>
										<span className="font-mono-num text-ink-muted uppercase">{srcKey}</span>
									</div>
									<span className="text-ink-faint">→</span>
									<label className="flex items-center gap-1.5">
										<span className="font-mono-num text-ink uppercase">{dst}</span>
										<input
											type="color"
											aria-label={`Remap ${srcKey}`}
											value={dst}
											onChange={(e) =>
												setOverrides((prev) => ({ ...prev, [srcKey]: e.target.value }))
											}
											className="h-4 w-5 cursor-pointer border-0 bg-transparent"
										/>
									</label>
								</div>
							)
						})}
					</div>
				)}

				{/* Footer Actions */}
				<div className="border-border-subtle flex items-center justify-end gap-1.5 border-t pt-2">
					<button
						type="button"
						onClick={handleCancel}
						className="ds-btn ds-btn-secondary h-7 px-3 text-[11px]"
					>
						{tr('Cancel')}
					</button>
					<button
						type="button"
						onClick={handleOk}
						className="ds-btn ds-btn-primary h-7 px-3 text-[11px]"
					>
						{tr('OK')}
					</button>
				</div>
			</div>
		</div>
	)
}
