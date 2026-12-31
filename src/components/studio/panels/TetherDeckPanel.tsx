// Camera Tether Control Deck (Canon WPD USB-PTP + CCAPI + gphoto2 + Virtual Demo)
// -------------------------------------------------------------------------------
// Compact Capture One-style camera controller embedded in Shoot Session panel:
// auto-discover or direct-IP connect, live telemetry (battery / shots / lens / mode),
// full-stage Live View launcher, auto-detected writable Exposure Triad + Shooting Mode
// + Kelvin Temperature + progressive-disclosure Metering/Drive/Picture Style/Format,
// AF trigger, and remote Shutter Release auto-saving to the bound Shoot Session folder.

import {
	Aperture,
	Battery,
	Camera,
	ChevronDown,
	ChevronRight,
	Crosshair,
	Eye,
	EyeOff,
	Loader2,
	Lock,
	Maximize2,
	Plug,
	RefreshCw,
	Search,
	Unplug,
	Wifi,
	X
} from 'lucide-react'
import { useState } from 'react'
import { formatQualityValue, formatTetherOptionLabel } from '../../../lib/tether/tetherClient'
import type { TetherSettingControl, TetherSettingKey } from '../../../lib/tether/tetherTypes'
import { useStudioStore } from '../../../store/studioStore'
import { useTetherStore } from '../../../store/tetherStore'
import { useTr } from '../../../lib/i18n'

function CameraSelectControl({
	label,
	settingKey,
	control,
	disabled,
	modeName,
	onChange
}: {
	label: string
	settingKey: TetherSettingKey
	control: TetherSettingControl
	disabled: boolean
	modeName?: string
	onChange: (key: TetherSettingKey, value: string) => void
}) {
	const tr = useTr()
	const displayLabel = tr(label)
	const options = control.ability.length > 0 ? control.ability : [control.value]
	const isQuality = settingKey === 'quality'
	const normalizedCurrent = isQuality ? formatQualityValue(control.value) : control.value
	const currentVal = isQuality
		? (options.find((o) => formatQualityValue(o) === normalizedCurrent) ??
			options[0] ??
			control.value)
		: control.value
	const isWritable = control.writable ?? options.length > 1
	const selectId = `tether-setting-${settingKey}`

	return (
		<label
			htmlFor={selectId}
			title={
				isWritable
					? `${displayLabel}: ${formatTetherOptionLabel(settingKey, currentVal)}`
					: `${displayLabel} is camera-controlled${modeName ? ` in ${modeName} mode` : ''} — switch Mode to M or Fv to adjust`
			}
			className="min-w-0 space-y-0.5"
		>
			<span className="text-ink-faint flex items-center gap-0.5 text-[9px] font-semibold tracking-wide uppercase">
				<span className="truncate">{displayLabel}</span>
				{!isWritable && <Lock className="h-2.5 w-2.5 shrink-0 opacity-70" aria-hidden="true" />}
			</span>
			<select
				id={selectId}
				name={selectId}
				aria-label={displayLabel}
				disabled={disabled || !isWritable}
				value={currentVal}
				onChange={(e) => onChange(settingKey, e.target.value)}
				className="bg-surface border-border-subtle font-mono-num h-6 w-full min-w-0 rounded border px-1 text-[10px] disabled:opacity-50"
			>
				{!options.includes(currentVal) && (
					<option value={currentVal}>{formatTetherOptionLabel(settingKey, currentVal)}</option>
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

export function TetherDeckPanel() {
	const tr = useTr()
	const devices = useTetherStore((s) => s.devices)
	const discovering = useTetherStore((s) => s.discovering)
	const connecting = useTetherStore((s) => s.connecting)
	const capturing = useTetherStore((s) => s.capturing)
	const focusing = useTetherStore((s) => s.focusing)
	const updatingKey = useTetherStore((s) => s.updatingKey)
	const cameraState = useTetherStore((s) => s.cameraState)
	const ccapiIp = useTetherStore((s) => s.ccapiIp)
	const autoAfOnCapture = useTetherStore((s) => s.autoAfOnCapture)
	const lastError = useTetherStore((s) => s.lastError)

	const setCcapiIp = useTetherStore((s) => s.setCcapiIp)
	const setAutoAfOnCapture = useTetherStore((s) => s.setAutoAfOnCapture)
	const clearError = useTetherStore((s) => s.clearError)
	const discoverCameras = useTetherStore((s) => s.discoverCameras)
	const connectDevice = useTetherStore((s) => s.connectDevice)
	const connectByCcapiIp = useTetherStore((s) => s.connectByCcapiIp)
	const connectVirtualDemo = useTetherStore((s) => s.connectVirtualDemo)
	const disconnect = useTetherStore((s) => s.disconnect)
	const refreshState = useTetherStore((s) => s.refreshState)
	const setSetting = useTetherStore((s) => s.setSetting)
	const triggerAf = useTetherStore((s) => s.triggerAf)
	const setLiveView = useTetherStore((s) => s.setLiveView)
	const captureShot = useTetherStore((s) => s.captureShot)

	const shootStageMode = useStudioStore((s) => s.shootStageMode)
	const setShootStageMode = useStudioStore((s) => s.setShootStageMode)

	const [expanded, setExpanded] = useState(true)
	const [showMoreControls, setShowMoreControls] = useState(false)

	const { connected, device, settings, liveViewActive } = cameraState
	const modeName = settings.shootingMode?.value
	const hasMoreControls = Boolean(
		settings.drive || settings.metering || settings.pictureStyle || settings.quality
	)

	return (
		<section className="border-border-subtle space-y-2 border-b pb-2.5 text-[11px]">
			{/* Section Header */}
			<div className="flex items-center justify-between gap-1">
				<button
					type="button"
					aria-expanded={expanded}
					onClick={() => setExpanded((v) => !v)}
					className="text-ink-muted hover:text-ink flex items-center gap-1.5 text-[10px] font-semibold tracking-wide uppercase"
				>
					<Camera className="text-accent h-3 w-3 shrink-0" aria-hidden="true" />
					<span>{tr('Camera Tether')}</span>
					{connected && (
						<span
							className="bg-accent inline-block h-1.5 w-1.5 rounded-full"
							title={tr('Camera connected')}
						/>
					)}
				</button>

				<div className="flex items-center gap-0.5">
					{connected ? (
						<>
							<button
								type="button"
								title={tr('Sync camera settings')}
								aria-label={tr('Sync camera settings')}
								onClick={() => void refreshState()}
								className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5"
							>
								<RefreshCw className="h-3 w-3" aria-hidden="true" />
							</button>
							<button
								type="button"
								title={tr('Disconnect camera')}
								aria-label={tr('Disconnect camera')}
								onClick={() => void disconnect()}
								className="hover:bg-hover text-ink-muted hover:text-danger rounded p-0.5"
							>
								<Unplug className="h-3 w-3" aria-hidden="true" />
							</button>
						</>
					) : (
						<button
							type="button"
							title={tr('Connect simulated EOS R5 demo camera to test tethering without hardware')}
							onClick={() => void connectVirtualDemo()}
							className="border-border-subtle bg-surface text-ink-muted hover:bg-hover hover:text-ink rounded border px-1.5 py-0.5 text-[9.5px] font-medium"
						>
							{tr('Demo Cam')}
						</button>
					)}
				</div>
			</div>

			{expanded && (
				<div className="space-y-2">
					{lastError && (
						<div className="border-danger/50 bg-danger/10 text-danger flex items-start justify-between gap-1.5 rounded border px-2 py-1 text-[10px]">
							<span className="min-w-0 break-words">{lastError}</span>
							<button
								type="button"
								aria-label={tr('Dismiss tether error')}
								onClick={clearError}
								className="shrink-0 p-0.5"
							>
								<X className="h-2.5 w-2.5" aria-hidden="true" />
							</button>
						</div>
					)}

					{!connected ? (
						<div className="space-y-1.5">
							{/* Direct Canon CCAPI IP Connect */}
							<div className="flex items-center gap-1">
								<div className="bg-surface border-border-subtle flex h-6 min-w-0 flex-1 items-center gap-1 rounded border px-1.5">
									<Wifi className="text-ink-faint h-3 w-3 shrink-0" aria-hidden="true" />
									<input
										id="tether-ccapi-ip"
										name="tetherCcapiIp"
										type="text"
										value={ccapiIp}
										onChange={(e) => setCcapiIp(e.target.value)}
										onKeyDown={(e) => {
											if (e.key === 'Enter') void connectByCcapiIp()
										}}
										placeholder="192.168.1.2:8080"
										title={tr('Canon CCAPI Wi-Fi / USB-IP address')}
										className="font-mono-num text-ink placeholder:text-ink-faint w-full min-w-0 bg-transparent text-[10px] focus:outline-none focus-visible:outline-none"
									/>
								</div>
								<button
									type="button"
									disabled={connecting}
									onClick={() => void connectByCcapiIp()}
									className="ds-btn ds-btn-secondary h-6 shrink-0 px-2 text-[10px] disabled:opacity-45"
								>
									{connecting ? (
										<Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
									) : (
										<Plug className="h-3 w-3" aria-hidden="true" />
									)}
									<span>{tr('Connect')}</span>
								</button>
							</div>

							{/* Auto-Discover (Native USB-PTP + SSDP CCAPI + gphoto2) */}
							<button
								type="button"
								disabled={discovering}
								onClick={() => void discoverCameras()}
								className="border-border-subtle bg-surface hover:bg-hover flex h-6 w-full items-center justify-center gap-1.5 rounded border text-[10px] font-medium disabled:opacity-45"
							>
								{discovering ? (
									<Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
								) : (
									<Search className="h-3 w-3" aria-hidden="true" />
								)}
								<span>
									{discovering ? tr('Scanning USB & Wi-Fi…') : tr('Scan Cameras (USB / CCAPI)')}
								</span>
							</button>

							{/* Discovered Devices */}
							{devices.length > 0 && (
								<div className="space-y-1">
									{devices.map((dev) => (
										<div
											key={dev.id}
											title={dev.hint ?? `${dev.name} (${dev.endpoint})`}
											className="bg-surface border-border-subtle flex items-center justify-between gap-1.5 rounded border px-2 py-1"
										>
											<div className="min-w-0">
												<div className="text-ink truncate text-[10.5px] font-medium">
													{dev.name}
												</div>
												<div className="text-ink-faint font-mono-num truncate text-[9px] uppercase">
													{dev.transport === 'canon-ccapi'
														? 'CCAPI'
														: dev.transport === 'wpd-usb'
															? tr('USB-PTP (Native)')
															: dev.transport === 'gphoto2-usb'
																? tr('USB-PTP')
																: tr('USB Detected')}
												</div>
											</div>
											{dev.controllable ? (
												<button
													type="button"
													disabled={connecting}
													onClick={() => void connectDevice(dev.transport, dev.endpoint)}
													className="ds-btn ds-btn-primary h-5 shrink-0 px-2 text-[9.5px]"
												>
													{tr('Connect')}
												</button>
											) : (
												<span className="text-ink-faint shrink-0 text-[9px]">
													{tr('CCAPI / gphoto2')}
												</span>
											)}
										</div>
									))}
								</div>
							)}
						</div>
					) : (
						<div className="space-y-2">
							{/* Active Camera Telemetry HUD */}
							<div className="bg-well/55 border-border-subtle rounded border px-2 py-1.5">
								<div className="flex items-center justify-between gap-1">
									<span className="text-ink truncate text-[11px] font-semibold">
										{device?.name ?? tr('Connected Camera')}
									</span>
									<div className="font-mono-num text-ink-muted flex shrink-0 items-center gap-1.5 text-[9.5px]">
										{cameraState.batteryLevel && (
											<span className="flex items-center gap-0.5" title={tr('Battery')}>
												<Battery className="h-3 w-3" aria-hidden="true" />
												{cameraState.batteryLevel}
											</span>
										)}
										{cameraState.shotsRemaining != null && (
											<span title={tr('Shots remaining')}>{cameraState.shotsRemaining} left</span>
										)}
									</div>
								</div>
								{cameraState.lens && (
									<div className="text-ink-faint truncate text-[9.5px]">{cameraState.lens}</div>
								)}
							</div>

							{/* Main-Stage Live View & AF Controls */}
							<div className="flex items-center gap-1">
								<button
									type="button"
									aria-pressed={liveViewActive}
									title={
										liveViewActive
											? tr('Stop Live View')
											: tr('Start full-stage Live View in the main viewport')
									}
									onClick={() => void setLiveView(!liveViewActive, { takeoverStage: true })}
									className={`flex h-6 flex-1 items-center justify-center gap-1 rounded px-2 text-[10px] font-medium transition-colors ${
										liveViewActive
											? 'bg-accent-soft text-accent-ink'
											: 'border-border-subtle bg-surface text-ink-muted hover:bg-hover hover:text-ink border'
									}`}
								>
									{liveViewActive ? (
										<EyeOff className="h-3 w-3" aria-hidden="true" />
									) : (
										<Eye className="h-3 w-3" aria-hidden="true" />
									)}
									<span>{liveViewActive ? tr('Stop Live View') : tr('Live View')}</span>
								</button>
								{liveViewActive && shootStageMode !== 'liveview' && (
									<button
										type="button"
										title={tr('Focus full-stage Live View')}
										aria-label={tr('Focus Live View stage')}
										onClick={() => setShootStageMode('liveview')}
										className="border-border-subtle bg-surface hover:bg-hover text-ink-muted hover:text-ink flex h-6 w-6 shrink-0 items-center justify-center rounded border"
									>
										<Maximize2 className="h-3 w-3" aria-hidden="true" />
									</button>
								)}
								<button
									type="button"
									disabled={focusing}
									title={tr('Trigger camera autofocus')}
									onClick={() => void triggerAf()}
									className="border-border-subtle bg-surface hover:bg-hover text-ink-muted hover:text-ink flex h-6 items-center gap-1 rounded border px-2 text-[10px] font-medium disabled:opacity-50"
								>
									{focusing ? (
										<Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
									) : (
										<Crosshair className="h-3 w-3" aria-hidden="true" />
									)}
									<span>{tr('AF')}</span>
								</button>
							</div>

							{/* Exposure Triad: Shutter · Aperture · ISO */}
							{(settings.tv || settings.av || settings.iso) && (
								<div className="grid grid-cols-3 gap-1">
									{settings.tv && (
										<CameraSelectControl
											label="Shutter"
											settingKey="tv"
											control={settings.tv}
											disabled={updatingKey === 'tv'}
											modeName={modeName}
											onChange={(k, v) => void setSetting(k, v)}
										/>
									)}
									{settings.av && (
										<CameraSelectControl
											label="Aperture"
											settingKey="av"
											control={settings.av}
											disabled={updatingKey === 'av'}
											modeName={modeName}
											onChange={(k, v) => void setSetting(k, v)}
										/>
									)}
									{settings.iso && (
										<CameraSelectControl
											label="ISO"
											settingKey="iso"
											control={settings.iso}
											disabled={updatingKey === 'iso'}
											modeName={modeName}
											onChange={(k, v) => void setSetting(k, v)}
										/>
									)}
								</div>
							)}

							{/* Mode · EV Comp · WB · Kelvin */}
							{(settings.shootingMode ||
								settings.exposure ||
								settings.wb ||
								settings.colorTemp) && (
								<div className="grid grid-cols-2 gap-1">
									{settings.shootingMode && (
										<CameraSelectControl
											label="Mode"
											settingKey="shootingMode"
											control={settings.shootingMode}
											disabled={updatingKey === 'shootingMode'}
											onChange={(k, v) => void setSetting(k, v)}
										/>
									)}
									{settings.exposure && (
										<CameraSelectControl
											label="EV Comp"
											settingKey="exposure"
											control={settings.exposure}
											disabled={updatingKey === 'exposure'}
											modeName={modeName}
											onChange={(k, v) => void setSetting(k, v)}
										/>
									)}
									{settings.wb && (
										<CameraSelectControl
											label="WB"
											settingKey="wb"
											control={settings.wb}
											disabled={updatingKey === 'wb'}
											modeName={modeName}
											onChange={(k, v) => void setSetting(k, v)}
										/>
									)}
									{settings.colorTemp && (
										<CameraSelectControl
											label="Kelvin"
											settingKey="colorTemp"
											control={settings.colorTemp}
											disabled={updatingKey === 'colorTemp'}
											modeName={modeName}
											onChange={(k, v) => void setSetting(k, v)}
										/>
									)}
								</div>
							)}

							{/* Progressive Disclosure: Drive · Metering · Picture Style · Format */}
							{hasMoreControls && (
								<div>
									<button
										type="button"
										aria-expanded={showMoreControls}
										onClick={() => setShowMoreControls((v) => !v)}
										className="text-ink-faint hover:text-ink flex items-center gap-1 py-0.5 text-[9.5px] font-medium"
									>
										{showMoreControls ? (
											<ChevronDown className="h-3 w-3" aria-hidden="true" />
										) : (
											<ChevronRight className="h-3 w-3" aria-hidden="true" />
										)}
										<span>{tr('Drive · Metering · Style')}</span>
									</button>
									{showMoreControls && (
										<div className="mt-1 grid grid-cols-2 gap-1">
											{settings.drive && (
												<CameraSelectControl
													label="Drive"
													settingKey="drive"
													control={settings.drive}
													disabled={updatingKey === 'drive'}
													modeName={modeName}
													onChange={(k, v) => void setSetting(k, v)}
												/>
											)}
											{settings.metering && (
												<CameraSelectControl
													label="Metering"
													settingKey="metering"
													control={settings.metering}
													disabled={updatingKey === 'metering'}
													modeName={modeName}
													onChange={(k, v) => void setSetting(k, v)}
												/>
											)}
											{settings.pictureStyle && (
												<CameraSelectControl
													label="Style"
													settingKey="pictureStyle"
													control={settings.pictureStyle}
													disabled={updatingKey === 'pictureStyle'}
													modeName={modeName}
													onChange={(k, v) => void setSetting(k, v)}
												/>
											)}
											{settings.quality && (
												<CameraSelectControl
													label="Format"
													settingKey="quality"
													control={settings.quality}
													disabled={updatingKey === 'quality'}
													modeName={modeName}
													onChange={(k, v) => void setSetting(k, v)}
												/>
											)}
										</div>
									)}
								</div>
							)}

							{/* Primary Remote Shutter Capture */}
							<div className="flex items-center gap-1.5 pt-0.5">
								<button
									type="button"
									disabled={capturing}
									onClick={() => void captureShot()}
									className="ds-btn ds-btn-primary h-7 flex-1 justify-center text-[11px] disabled:opacity-45"
								>
									{capturing ? (
										<Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
									) : (
										<Aperture className="h-3.5 w-3.5" aria-hidden="true" />
									)}
									<span>{capturing ? tr('Capturing…') : tr('Capture Shot')}</span>
								</button>
								<label
									htmlFor="tether-auto-af"
									title={tr('Autofocus before triggering shutter')}
									className="text-ink-muted flex shrink-0 cursor-pointer items-center gap-1 text-[10px]"
								>
									<input
										id="tether-auto-af"
										name="tetherAutoAf"
										type="checkbox"
										checked={autoAfOnCapture}
										onChange={(e) => setAutoAfOnCapture(e.target.checked)}
									/>
									<span>{tr('AF')}</span>
								</label>
							</div>
						</div>
					)}
				</div>
			)}
		</section>
	)
}
