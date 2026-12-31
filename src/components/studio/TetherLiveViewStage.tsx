// Full-Stage Camera Tether Live View Monitor (Shoot Persona)
// ----------------------------------------------------------
// Takes over the main Shoot center stage for real-time camera framing, click-to-focus AF
// directly on the live feed, hardware 1x/5x/10x focus check zoom, rule-of-thirds + onion-skin
// ghosting, and a floating single-row Exposure & Capture Console.

import {
	Aperture,
	Battery,
	Camera,
	Crosshair,
	FolderOpen,
	Grid3x3,
	Layers,
	Loader2,
	Lock,
	X
} from 'lucide-react'
import { useRef, type MouseEvent } from 'react'
import { formatTetherOptionLabel } from '../../lib/tether/tetherClient'
import type { TetherSettingControl, TetherSettingKey } from '../../lib/tether/tetherTypes'
import { useShootStore } from '../../store/shootStore'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { useTetherStore } from '../../store/tetherStore'
import { useTr } from '../../lib/i18n'

function StageDialSelect({
	label,
	settingKey,
	control,
	busy,
	modeName,
	onChange
}: {
	label: string
	settingKey: TetherSettingKey
	control: TetherSettingControl
	busy: boolean
	modeName?: string
	onChange: (key: TetherSettingKey, value: string) => void
}) {
	const tr = useTr()
	const displayLabel = tr(label)
	const options = control.ability.length > 0 ? control.ability : [control.value]
	const isWritable = control.writable ?? options.length > 1
	const selectId = `stage-tether-${settingKey}`

	return (
		<label
			htmlFor={selectId}
			title={
				isWritable
					? `${displayLabel}: ${formatTetherOptionLabel(settingKey, control.value)}`
					: `${displayLabel} is locked by camera${modeName ? ` (${modeName} mode)` : ''}`
			}
			className="flex min-w-0 flex-col gap-0.5"
		>
			<span className="text-ink-faint flex items-center gap-0.5 text-[9px] font-semibold tracking-wide uppercase">
				<span>{displayLabel}</span>
				{!isWritable && <Lock className="h-2.5 w-2.5 opacity-70" aria-hidden="true" />}
			</span>
			<select
				id={selectId}
				name={selectId}
				aria-label={displayLabel}
				disabled={busy || !isWritable}
				value={control.value}
				onChange={(e) => onChange(settingKey, e.target.value)}
				className="bg-surface border-border-subtle font-mono-num text-ink h-6 min-w-[62px] rounded border px-1.5 text-[10.5px] disabled:opacity-50"
			>
				{!options.includes(control.value) && (
					<option value={control.value}>
						{formatTetherOptionLabel(settingKey, control.value)}
					</option>
				)}
				{options.map((opt) => (
					<option key={opt} value={opt}>
						{formatTetherOptionLabel(settingKey, opt)}
					</option>
				))}
			</select>
		</label>
	)
}

export function TetherLiveViewStage() {
	const tr = useTr()
	const cameraState = useTetherStore((s) => s.cameraState)
	const liveViewFrameUrl = useTetherStore((s) => s.liveViewFrameUrl)
	const showLiveViewGrid = useTetherStore((s) => s.showLiveViewGrid)
	const ghostOpacity = useTetherStore((s) => s.ghostOpacity)
	const focusPoint = useTetherStore((s) => s.focusPoint)
	const focusing = useTetherStore((s) => s.focusing)
	const capturing = useTetherStore((s) => s.capturing)
	const updatingKey = useTetherStore((s) => s.updatingKey)
	const lastError = useTetherStore((s) => s.lastError)

	const setShowLiveViewGrid = useTetherStore((s) => s.setShowLiveViewGrid)
	const setGhostOpacity = useTetherStore((s) => s.setGhostOpacity)
	const setLiveView = useTetherStore((s) => s.setLiveView)
	const setLiveViewZoom = useTetherStore((s) => s.setLiveViewZoom)
	const setSetting = useTetherStore((s) => s.setSetting)
	const focusAt = useTetherStore((s) => s.focusAt)
	const triggerAf = useTetherStore((s) => s.triggerAf)
	const captureShot = useTetherStore((s) => s.captureShot)
	const connectVirtualDemo = useTetherStore((s) => s.connectVirtualDemo)
	const clearError = useTetherStore((s) => s.clearError)

	const folderName = useShootStore((s) => s.folderName)
	const items = useShootStore((s) => s.items)
	const activeItemId = useShootStore((s) => s.activeItemId)
	const setShootStageMode = useStudioStore((s) => s.setShootStageMode)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))

	const frameImgRef = useRef<HTMLImageElement>(null)
	const { connected, device, settings, liveViewActive } = cameraState
	const liveZoom = cameraState.liveViewZoom ?? 1
	const modeName = settings.shootingMode?.value

	// Onion-skin ghost source: active filmstrip thumbnail or top raster layer of current document
	const activeItem = items.find((i) => i.id === activeItemId)
	const topRasterSrc = activeDoc.layers.find((l) => l.visible && l.srcDataUrl)?.srcDataUrl
	const ghostSrc = topRasterSrc ?? activeItem?.thumbUrl ?? null

	const handleFrameClick = (e: MouseEvent<HTMLDivElement>) => {
		if (!connected || !liveViewActive || capturing) return
		const el = frameImgRef.current ?? e.currentTarget
		const rect = el.getBoundingClientRect()
		if (rect.width <= 0 || rect.height <= 0) return
		const nx = (e.clientX - rect.left) / rect.width
		const ny = (e.clientY - rect.top) / rect.height
		if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return
		void focusAt(nx, ny)
	}

	return (
		<div className="bg-well absolute inset-0 z-30 flex flex-col overflow-hidden select-none">
			{/* Top Live View HUD Bar */}
			<div className="bg-panel border-border-subtle flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3 text-[11px]">
				<div className="flex min-w-0 items-center gap-2">
					<span className="flex items-center gap-1.5 font-semibold">
						<span
							className={`inline-block h-2 w-2 rounded-full ${
								connected && liveViewActive ? 'bg-accent animate-pulse' : 'bg-ink-faint/50'
							}`}
						/>
						<span className="text-ink truncate">
							{connected ? (device?.name ?? 'Camera Live View') : tr('Camera Live View')}
						</span>
					</span>
					{connected && cameraState.batteryLevel && (
						<span className="text-ink-muted font-mono-num flex items-center gap-0.5 text-[10px]">
							<Battery className="h-3 w-3" aria-hidden="true" />
							{cameraState.batteryLevel}
						</span>
					)}
					{connected && cameraState.shotsRemaining != null && (
						<span className="text-ink-muted font-mono-num text-[10px]">
							{cameraState.shotsRemaining} left
						</span>
					)}
					{folderName && (
						<span
							title={`Tethered shots save automatically to ${folderName}`}
							className="bg-surface border-border-subtle text-ink-muted hidden items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] sm:flex"
						>
							<FolderOpen className="h-3 w-3 shrink-0" aria-hidden="true" />
							<span className="max-w-[180px] truncate">{folderName}</span>
						</span>
					)}
				</div>

				<div className="flex items-center gap-1.5">
					{/* Hardware 1x / 5x / 10x Focus Check Zoom */}
					{connected && liveViewActive && (
						<div role="group" aria-label={tr('Live View focus zoom')} className="ds-segmented">
							{([1, 5, 10] as const).map((z) => (
								<button
									key={z}
									type="button"
									aria-pressed={liveZoom === z}
									onClick={() => void setLiveViewZoom(z)}
									className="ds-segmented-btn font-mono-num h-5 px-1.5 text-[10px]"
								>
									{z}×
								</button>
							))}
						</div>
					)}

					<button
						type="button"
						aria-pressed={showLiveViewGrid}
						title={tr('Toggle rule-of-thirds overlay')}
						onClick={() => setShowLiveViewGrid(!showLiveViewGrid)}
						className={`flex h-6 items-center gap-1 rounded px-2 text-[10px] font-medium transition-colors ${
							showLiveViewGrid
								? 'bg-accent-soft text-accent-ink'
								: 'border-border-subtle bg-surface text-ink-muted hover:bg-hover border'
						}`}
					>
						<Grid3x3 className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Grid')}</span>
					</button>

					{ghostSrc && (
						<div
							title={tr('Onion-skin overlay opacity against active shot')}
							className="border-border-subtle bg-surface flex h-6 items-center gap-1.5 rounded border px-2 text-[10px]"
						>
							<Layers className="text-ink-muted h-3 w-3 shrink-0" aria-hidden="true" />
							<input
								id="liveview-ghost-opacity"
								name="liveviewGhostOpacity"
								type="range"
								min={0}
								max={0.7}
								step={0.05}
								value={ghostOpacity}
								onChange={(e) => setGhostOpacity(Number.parseFloat(e.target.value))}
								aria-label={tr('Ghost overlay opacity')}
								className="w-14"
							/>
							<span className="font-mono-num text-ink-muted w-6 text-right text-[9.5px]">
								{Math.round(ghostOpacity * 100)}%
							</span>
						</div>
					)}

					<button
						type="button"
						title={tr('Return to Loupe view')}
						onClick={() => setShootStageMode('loupe')}
						className="border-border-subtle bg-surface hover:bg-hover text-ink-muted hover:text-ink flex h-6 items-center gap-1 rounded border px-2 text-[10px] font-medium"
					>
						<X className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Loupe')}</span>
					</button>
				</div>
			</div>

			{lastError && (
				<div className="border-danger/40 bg-danger/10 text-danger flex items-center justify-between gap-2 border-b px-3 py-1 text-[10.5px]">
					<span className="truncate">{lastError}</span>
					<button
						type="button"
						aria-label={tr('Dismiss error')}
						onClick={clearError}
						className="shrink-0 p-0.5"
					>
						<X className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>
			)}

			{/* Main Interactive Live View Frame */}
			<div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4">
				{!connected ? (
					<div className="bg-panel border-border-subtle flex max-w-sm flex-col items-center gap-2.5 rounded-lg border px-6 py-5 text-center">
						<Camera className="text-accent h-6 w-6" aria-hidden="true" />
						<div className="text-ink text-[12px] font-semibold">{tr('No Camera Connected')}</div>
						<div className="flex items-center gap-2">
							<button
								type="button"
								onClick={() =>
									void connectVirtualDemo().then((ok) => {
										if (ok) void setLiveView(true)
									})
								}
								className="ds-btn ds-btn-primary h-7 px-3 text-[11px]"
							>
								{tr('Start Demo Live View')}
							</button>
							<button
								type="button"
								onClick={() => setShootStageMode('loupe')}
								className="ds-btn ds-btn-secondary h-7 px-3 text-[11px]"
							>
								{tr('Back to Loupe')}
							</button>
						</div>
					</div>
				) : !liveViewActive ? (
					<div className="bg-panel border-border-subtle flex flex-col items-center gap-2.5 rounded-lg border px-6 py-5 text-center">
						<Camera className="text-accent h-6 w-6" aria-hidden="true" />
						<div className="text-ink text-[12px] font-semibold">
							{device?.name ?? tr('Camera')} {tr('Ready')}
						</div>
						<button
							type="button"
							onClick={() => void setLiveView(true)}
							className="ds-btn ds-btn-primary h-7 px-3 text-[11px]"
						>
							{tr('Start Live View')}
						</button>
					</div>
				) : (
					<div
						onClick={handleFrameClick}
						title={tr('Click anywhere on frame to set AF focus point')}
						className="border-border-strong relative inline-flex max-h-full max-w-full cursor-crosshair items-center justify-center overflow-hidden rounded border bg-black shadow-lg"
					>
						{liveViewFrameUrl ? (
							<img
								ref={frameImgRef}
								src={liveViewFrameUrl}
								alt={tr('Live camera feed — click to focus')}
								draggable={false}
								style={
									liveZoom > 1
										? {
												transform: `scale(${liveZoom})`,
												transformOrigin: `${(focusPoint?.nx ?? 0.5) * 100}% ${(focusPoint?.ny ?? 0.5) * 100}%`
											}
										: undefined
								}
								className="block max-h-[calc(100vh-220px)] max-w-full object-contain transition-transform duration-150"
							/>
						) : (
							<div className="text-ink-faint flex aspect-[3/2] h-[360px] items-center justify-center gap-2 text-[11px]">
								<Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
								<span>{tr('Starting camera Live View…')}</span>
							</div>
						)}

						{/* Onion-skin Ghost Overlay */}
						{ghostSrc && ghostOpacity > 0.01 && liveViewFrameUrl && (
							<img
								src={ghostSrc}
								alt=""
								aria-hidden="true"
								draggable={false}
								style={{ opacity: ghostOpacity }}
								className="pointer-events-none absolute inset-0 h-full w-full object-contain"
							/>
						)}

						{/* Rule-of-Thirds Overlay */}
						{showLiveViewGrid && liveViewFrameUrl && (
							<div className="pointer-events-none absolute inset-0" aria-hidden="true">
								<span className="absolute top-1/3 right-0 left-0 h-px bg-white/25" />
								<span className="absolute top-2/3 right-0 left-0 h-px bg-white/25" />
								<span className="absolute top-0 bottom-0 left-1/3 w-px bg-white/25" />
								<span className="absolute top-0 bottom-0 left-2/3 w-px bg-white/25" />
							</div>
						)}

						{/* Click-to-Focus AF Reticle */}
						{focusPoint && liveViewFrameUrl && (
							<div
								aria-hidden="true"
								style={{
									left: `${focusPoint.nx * 100}%`,
									top: `${focusPoint.ny * 100}%`
								}}
								className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 transition-transform ${
									focusing ? 'scale-110' : 'scale-100'
								}`}
							>
								<div
									className={`relative h-12 w-12 ${
										focusing ? 'animate-pulse border-white/90' : 'border-accent'
									}`}
								>
									<span className="border-accent absolute top-0 left-0 h-3 w-3 border-t-2 border-l-2" />
									<span className="border-accent absolute top-0 right-0 h-3 w-3 border-t-2 border-r-2" />
									<span className="border-accent absolute bottom-0 left-0 h-3 w-3 border-b-2 border-l-2" />
									<span className="border-accent absolute right-0 bottom-0 h-3 w-3 border-r-2 border-b-2" />
									<span className="bg-accent absolute top-1/2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full" />
								</div>
							</div>
						)}

						{/* Subtle bottom-right Click-to-Focus Status Chip */}
						{liveViewFrameUrl && (
							<div className="pointer-events-none absolute right-2 bottom-2 flex items-center gap-1 rounded bg-black/65 px-2 py-0.5 text-[10px] text-white/90 backdrop-blur-xs">
								<Crosshair className="text-accent h-3 w-3" aria-hidden="true" />
								<span>{focusing ? tr('Focusing…') : tr('Click frame to focus')}</span>
							</div>
						)}
					</div>
				)}
			</div>

			{/* Bottom Floating Exposure & Capture Console */}
			{connected && (
				<div className="bg-panel border-border-subtle flex shrink-0 flex-wrap items-end justify-center gap-2 border-t px-3 py-2">
					{settings.shootingMode && (
						<StageDialSelect
							label="Mode"
							settingKey="shootingMode"
							control={settings.shootingMode}
							busy={updatingKey === 'shootingMode'}
							onChange={(k, v) => void setSetting(k, v)}
						/>
					)}
					{settings.tv && (
						<StageDialSelect
							label="Shutter"
							settingKey="tv"
							control={settings.tv}
							busy={updatingKey === 'tv'}
							modeName={modeName}
							onChange={(k, v) => void setSetting(k, v)}
						/>
					)}
					{settings.av && (
						<StageDialSelect
							label="Aperture"
							settingKey="av"
							control={settings.av}
							busy={updatingKey === 'av'}
							modeName={modeName}
							onChange={(k, v) => void setSetting(k, v)}
						/>
					)}
					{settings.iso && (
						<StageDialSelect
							label="ISO"
							settingKey="iso"
							control={settings.iso}
							busy={updatingKey === 'iso'}
							modeName={modeName}
							onChange={(k, v) => void setSetting(k, v)}
						/>
					)}
					{settings.exposure && (
						<StageDialSelect
							label="EV"
							settingKey="exposure"
							control={settings.exposure}
							busy={updatingKey === 'exposure'}
							modeName={modeName}
							onChange={(k, v) => void setSetting(k, v)}
						/>
					)}
					{settings.colorTemp && (
						<StageDialSelect
							label="Kelvin"
							settingKey="colorTemp"
							control={settings.colorTemp}
							busy={updatingKey === 'colorTemp'}
							modeName={modeName}
							onChange={(k, v) => void setSetting(k, v)}
						/>
					)}

					<div className="bg-border-subtle mx-0.5 h-6 w-px shrink-0" aria-hidden="true" />

					<button
						type="button"
						disabled={focusing}
						onClick={() => void triggerAf()}
						className="border-border-subtle bg-surface hover:bg-hover text-ink flex h-6 items-center gap-1 rounded border px-2.5 text-[10.5px] font-medium disabled:opacity-50"
					>
						{focusing ? (
							<Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
						) : (
							<Crosshair className="h-3 w-3" aria-hidden="true" />
						)}
						<span>{tr('AF')}</span>
					</button>

					<button
						type="button"
						disabled={capturing}
						onClick={() => void captureShot()}
						className="ds-btn ds-btn-primary h-7 px-3.5 text-[11px] disabled:opacity-50"
					>
						{capturing ? (
							<Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
						) : (
							<Aperture className="h-3.5 w-3.5" aria-hidden="true" />
						)}
						<span>{capturing ? tr('Capturing…') : tr('Capture Shot')}</span>
					</button>
				</div>
			)}
		</div>
	)
}
