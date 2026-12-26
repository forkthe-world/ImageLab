// Camera Tethering Unified Client (Tauri Native Rust IPC + Virtual Studio Simulator)
// ----------------------------------------------------------------------------------
// Routes real hardware camera discovery, Canon CCAPI (Wi-Fi/USB-IP), and gphoto2 USB-PTP calls
// through Tauri IPC on desktop, with a zero-dependency Virtual Studio Camera simulator so the
// entire Tether Deck (Live View, exposure dials, shutter capture -> Shoot filmstrip) can be
// verified in browser or desktop without hardware plugged in.

import { isTauriRuntime } from '../platform'
import {
	EMPTY_TETHER_STATE,
	type TetherCameraDevice,
	type TetherCameraSettings,
	type TetherCameraState,
	type TetherCaptureResult,
	type TetherSavedFile,
	type TetherSettingKey,
	type TetherTransport
} from './tetherTypes'

interface VirtualCameraRuntime {
	connected: boolean
	liveViewActive: boolean
	liveViewZoom: number
	focusPoint: { nx: number; ny: number }
	shotSeq: number
	shotsRemaining: number
	settings: TetherCameraSettings
}

const VIRTUAL_AV_ABILITY = ['f1.4', 'f1.8', 'f2.0', 'f2.8', 'f4.0', 'f5.6', 'f8.0', 'f11', 'f16']
const VIRTUAL_TV_ABILITY = ['1/30', '1/60', '1/125', '1/250', '1/500', '1/1000', '1/2000', '1/4000']
const VIRTUAL_KELVIN_ABILITY = Array.from({ length: 16 }, (_, i) => String(2500 + i * 500))

function createVirtualDefaults(): VirtualCameraRuntime {
	return {
		connected: false,
		liveViewActive: false,
		liveViewZoom: 1,
		focusPoint: { nx: 0.5, ny: 0.5 },
		shotSeq: 1,
		shotsRemaining: 428,
		settings: {
			shootingMode: {
				value: 'M',
				ability: ['Fv', 'M', 'Av', 'Tv', 'P'],
				writable: true
			},
			av: {
				value: 'f2.8',
				ability: [...VIRTUAL_AV_ABILITY],
				writable: true
			},
			tv: {
				value: '1/250',
				ability: [...VIRTUAL_TV_ABILITY],
				writable: true
			},
			iso: {
				value: '200',
				ability: ['auto', '100', '200', '400', '800', '1600', '3200', '6400'],
				writable: true
			},
			exposure: {
				value: '0.0',
				ability: ['-2.0', '-1.3', '-0.7', '-0.3', '0.0', '+0.3', '+0.7', '+1.3', '+2.0'],
				writable: true
			},
			wb: {
				value: 'daylight',
				ability: [
					'auto',
					'daylight',
					'shade',
					'cloudy',
					'tungsten',
					'whitefluorescent',
					'flash',
					'colortemp'
				],
				writable: true
			},
			colorTemp: {
				value: '5500',
				ability: [...VIRTUAL_KELVIN_ABILITY],
				writable: true
			},
			drive: {
				value: 'single',
				ability: ['single', 'highspeed', 'lowspeed', 'self_2sec', 'self_10sec'],
				writable: true
			},
			metering: {
				value: 'evaluative',
				ability: ['evaluative', 'partial', 'spot', 'center_weighted'],
				writable: true
			},
			pictureStyle: {
				value: 'neutral',
				ability: [
					'auto',
					'standard',
					'portrait',
					'landscape',
					'finedetail',
					'neutral',
					'monochrome'
				],
				writable: true
			},
			quality: {
				value: 'RAW + JPG L',
				ability: ['raw|none', 'raw|large_fine', 'craw|large_fine', 'none|large_fine'],
				writable: true
			}
		}
	}
}

const virtualCam: VirtualCameraRuntime = createVirtualDefaults()

export const VIRTUAL_DEMO_DEVICE: TetherCameraDevice = {
	id: 'virtual:eos-r5-demo',
	name: 'EOS R5 (Virtual Demo)',
	manufacturer: 'Canon',
	transport: 'virtual-demo',
	endpoint: 'virtual://demo',
	controllable: true,
	hint: 'Simulated tethered body for testing Live View, exposure dials & capture flow'
}

async function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
	const { invoke } = await import('@tauri-apps/api/core')
	return invoke<T>(cmd, args)
}

function getVirtualState(): TetherCameraState {
	if (!virtualCam.connected) return { ...EMPTY_TETHER_STATE }
	return {
		connected: true,
		device: VIRTUAL_DEMO_DEVICE,
		firmware: '2.0.0-sim',
		lens: 'RF 50mm f/1.2L USM',
		batteryLevel: '88%',
		batteryQuality: 'good',
		shotsRemaining: virtualCam.shotsRemaining,
		liveViewActive: virtualCam.liveViewActive,
		liveViewZoom: virtualCam.liveViewZoom,
		settings: {
			shootingMode: virtualCam.settings.shootingMode
				? { ...virtualCam.settings.shootingMode }
				: null,
			av: virtualCam.settings.av ? { ...virtualCam.settings.av } : null,
			tv: virtualCam.settings.tv ? { ...virtualCam.settings.tv } : null,
			iso: virtualCam.settings.iso ? { ...virtualCam.settings.iso } : null,
			exposure: virtualCam.settings.exposure ? { ...virtualCam.settings.exposure } : null,
			wb: virtualCam.settings.wb ? { ...virtualCam.settings.wb } : null,
			colorTemp: virtualCam.settings.colorTemp ? { ...virtualCam.settings.colorTemp } : null,
			drive: virtualCam.settings.drive ? { ...virtualCam.settings.drive } : null,
			metering: virtualCam.settings.metering ? { ...virtualCam.settings.metering } : null,
			pictureStyle: virtualCam.settings.pictureStyle
				? { ...virtualCam.settings.pictureStyle }
				: null,
			quality: virtualCam.settings.quality ? { ...virtualCam.settings.quality } : null
		}
	}
}

function parseEvOffset(settings: TetherCameraSettings): number {
	const evStr = settings.exposure?.value ?? '0.0'
	const ev = Number.parseFloat(evStr)
	const iso = Number.parseInt(settings.iso?.value ?? '200', 10)
	const isoBoost = Number.isFinite(iso) ? Math.log2(Math.max(100, iso) / 200) * 0.14 : 0
	return (Number.isFinite(ev) ? ev * 0.22 : 0) + isoBoost
}

/** Generates a crisp synthetic studio frame reacting live to Exposure / ISO / WB dials. */
function renderVirtualFrameDataUrl(width: number, height: number, shotLabel?: string): string {
	if (typeof document === 'undefined') return ''
	const canvas = document.createElement('canvas')
	canvas.width = width
	canvas.height = height
	const ctx = canvas.getContext('2d')
	if (!ctx) return ''

	const evOffset = parseEvOffset(virtualCam.settings)
	const wb = virtualCam.settings.wb?.value ?? 'daylight'
	const kelvin = Number.parseInt(virtualCam.settings.colorTemp?.value ?? '5500', 10)
	const wbTint =
		wb === 'colortemp' && Number.isFinite(kelvin)
			? [
					Math.max(0.78, Math.min(1.22, 1 + ((kelvin - 5500) / 4500) * 0.2)),
					1.0,
					Math.max(0.78, Math.min(1.22, 1 - ((kelvin - 5500) / 4500) * 0.2))
				]
			: wb === 'tungsten'
				? [0.88, 0.96, 1.14]
				: wb === 'shade' || wb === 'cloudy'
					? [1.1, 1.02, 0.9]
					: wb === 'whitefluorescent'
						? [0.96, 1.06, 0.98]
						: [1.0, 1.0, 1.0]
	const gain = Math.max(0.35, Math.min(1.85, Math.pow(2, evOffset)))
	const rgb = (r: number, g: number, b: number) =>
		`rgb(${Math.min(255, Math.round(r * gain * wbTint[0]!))},${Math.min(255, Math.round(g * gain * wbTint[1]!))},${Math.min(255, Math.round(b * gain * wbTint[2]!))})`

	// Warm Atelier backdrop sweep
	const bg = ctx.createLinearGradient(0, 0, width, height)
	bg.addColorStop(0, rgb(42, 34, 29))
	bg.addColorStop(0.55, rgb(28, 22, 18))
	bg.addColorStop(1, rgb(18, 14, 11))
	ctx.fillStyle = bg
	ctx.fillRect(0, 0, width, height)

	// Studio key light falloff pool
	const cx = width * 0.5
	const cy = height * 0.48
	const key = ctx.createRadialGradient(
		cx - width * 0.08,
		cy - height * 0.1,
		width * 0.03,
		cx,
		cy,
		width * 0.45
	)
	key.addColorStop(0, rgb(224, 152, 92))
	key.addColorStop(0.45, rgb(120, 74, 44))
	key.addColorStop(1, 'rgba(18,14,11,0)')
	ctx.fillStyle = key
	ctx.fillRect(0, 0, width, height)

	// Tactile studio sphere subject + rim highlight
	const r = Math.min(width, height) * 0.24
	const sph = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.34, r * 0.06, cx, cy, r)
	sph.addColorStop(0, rgb(248, 232, 214))
	sph.addColorStop(0.55, rgb(196, 104, 30))
	sph.addColorStop(1, rgb(36, 24, 18))
	ctx.beginPath()
	ctx.arc(cx, cy, r, 0, Math.PI * 2)
	ctx.fillStyle = sph
	ctx.fill()

	// Subtle telemetry watermark on live view / virtual shot
	ctx.fillStyle = 'rgba(240, 231, 222, 0.82)'
	ctx.font = `600 ${Math.max(13, Math.round(height * 0.044))}px monospace`
	const hud = `${virtualCam.settings.tv?.value ?? '1/250'}  ${virtualCam.settings.av?.value ?? 'f2.8'}  ISO ${virtualCam.settings.iso?.value ?? '200'}  EV ${virtualCam.settings.exposure?.value ?? '0.0'}${shotLabel ? `  ·  ${shotLabel}` : ''}`
	ctx.fillText(hud, Math.round(width * 0.04), Math.round(height * 0.93))

	return canvas.toDataURL('image/jpeg', 0.9)
}

function shortRawToken(raw: string): string {
	const r = raw.trim().toLowerCase()
	if (r === 'raw') return 'RAW'
	if (r === 'craw') return 'cRAW'
	return raw.toUpperCase()
}

function shortJpegToken(jpeg: string): string {
	const j = jpeg.trim().toLowerCase()
	if (j === 'large_fine' || j === 'large_normal') return 'JPG L'
	if (j === 'medium_fine' || j === 'medium_normal') return 'JPG M'
	if (j === 'small1_fine' || j === 'small2' || j === 'small_fine') return 'JPG S'
	return `JPG ${jpeg.replace(/_/g, ' ')}`
}

export function formatQualityValue(rawPipeJpeg: string): string {
	if (rawPipeJpeg.includes('|')) {
		const [raw, jpeg] = rawPipeJpeg.split('|')
		if (!jpeg) return rawPipeJpeg
		if (raw === 'none') return shortJpegToken(jpeg)
		if (jpeg === 'none') return shortRawToken(raw)
		return `${shortRawToken(raw)} + ${shortJpegToken(jpeg)}`
	}
	// Normalize verbose CCAPI / Rust strings ("RAW (raw) + JPEG (large_fine)")
	const pairMatch = /^RAW \(([^)]+)\)\s*\+\s*JPEG \(([^)]+)\)$/i.exec(rawPipeJpeg.trim())
	if (pairMatch) return `${shortRawToken(pairMatch[1]!)} + ${shortJpegToken(pairMatch[2]!)}`
	const rawOnly = /^RAW \(([^)]+)\)$/i.exec(rawPipeJpeg.trim())
	if (rawOnly) return shortRawToken(rawOnly[1]!)
	const jpgOnly = /^JPEG \(([^)]+)\)$/i.exec(rawPipeJpeg.trim())
	if (jpgOnly) return shortJpegToken(jpgOnly[1]!)
	return rawPipeJpeg
}

const WB_LABELS: Record<string, string> = {
	auto: 'Auto',
	awbwhite: 'Auto (White)',
	daylight: 'Daylight',
	shade: 'Shade',
	cloudy: 'Cloudy',
	tungsten: 'Tungsten',
	whitefluorescent: 'Fluorescent',
	flash: 'Flash',
	custom: 'Custom',
	colortemp: 'Kelvin'
}

const DRIVE_LABELS: Record<string, string> = {
	single: 'Single',
	highspeed: 'High Cont.',
	lowspeed: 'Low Cont.',
	highspeed_plus: 'High+ Cont.',
	self_2sec: '2s Timer',
	self_10sec: '10s Timer',
	silent_single: 'Silent Single'
}

const METERING_LABELS: Record<string, string> = {
	evaluative: 'Evaluative',
	partial: 'Partial',
	spot: 'Spot',
	center_weighted: 'Center-Wt.'
}

const PICTURE_STYLE_LABELS: Record<string, string> = {
	auto: 'Auto',
	standard: 'Standard',
	portrait: 'Portrait',
	landscape: 'Landscape',
	finedetail: 'Fine Detail',
	neutral: 'Neutral',
	faithful: 'Faithful',
	monochrome: 'Monochrome',
	user1: 'User 1',
	user2: 'User 2',
	user3: 'User 3'
}

export function formatTetherOptionLabel(key: TetherSettingKey, rawValue: string): string {
	if (key === 'quality') return formatQualityValue(rawValue)
	if (key === 'colorTemp') return `${rawValue}K`
	if (key === 'wb') {
		const mapped = WB_LABELS[rawValue.toLowerCase()]
		if (mapped) return mapped
	}
	if (key === 'drive') {
		const mapped = DRIVE_LABELS[rawValue.toLowerCase()]
		if (mapped) return mapped
	}
	if (key === 'metering') {
		const mapped = METERING_LABELS[rawValue.toLowerCase()]
		if (mapped) return mapped
	}
	if (key === 'pictureStyle') {
		const mapped = PICTURE_STYLE_LABELS[rawValue.toLowerCase()]
		if (mapped) return mapped
	}
	if (key === 'iso' && rawValue.toLowerCase() === 'auto') return 'Auto'
	return rawValue
}

export async function discoverTetherCameras(): Promise<TetherCameraDevice[]> {
	if (!isTauriRuntime()) {
		return []
	}
	return invokeTauri<TetherCameraDevice[]>('tether_discover')
}

export async function connectTetherCamera(
	transport: TetherTransport,
	endpoint: string
): Promise<TetherCameraState> {
	if (transport === 'virtual-demo') {
		virtualCam.connected = true
		virtualCam.liveViewActive = false
		return getVirtualState()
	}
	if (!isTauriRuntime()) {
		throw new Error(
			'Direct USB/CCAPI camera tethering runs in the ImageLab Desktop app (Tauri). Use Demo Cam to test in browser.'
		)
	}
	virtualCam.connected = false
	return invokeTauri<TetherCameraState>('tether_connect', { transport, endpoint })
}

export async function disconnectTetherCamera(): Promise<void> {
	if (virtualCam.connected) {
		virtualCam.connected = false
		virtualCam.liveViewActive = false
		return
	}
	if (!isTauriRuntime()) return
	await invokeTauri<void>('tether_disconnect')
}

export async function getTetherCameraState(): Promise<TetherCameraState> {
	if (virtualCam.connected) return getVirtualState()
	if (!isTauriRuntime()) return { ...EMPTY_TETHER_STATE }
	return invokeTauri<TetherCameraState>('tether_get_state')
}

export async function setTetherCameraSetting(
	key: TetherSettingKey,
	value: string
): Promise<TetherCameraState> {
	if (virtualCam.connected) {
		const slot = virtualCam.settings[key]
		if (slot) {
			slot.value = key === 'quality' ? formatQualityValue(value) : value
		}
		if (key === 'colorTemp' && virtualCam.settings.wb) {
			virtualCam.settings.wb.value = 'colortemp'
		}
		if (key === 'shootingMode') {
			const avWritable = value === 'M' || value === 'Av' || value === 'Fv'
			const tvWritable = value === 'M' || value === 'Tv' || value === 'Fv'
			if (virtualCam.settings.av) {
				virtualCam.settings.av.writable = avWritable
				virtualCam.settings.av.ability = avWritable
					? [...VIRTUAL_AV_ABILITY]
					: [virtualCam.settings.av.value]
			}
			if (virtualCam.settings.tv) {
				virtualCam.settings.tv.writable = tvWritable
				virtualCam.settings.tv.ability = tvWritable
					? [...VIRTUAL_TV_ABILITY]
					: [virtualCam.settings.tv.value]
			}
		}
		return getVirtualState()
	}
	if (!isTauriRuntime()) throw new Error('Desktop app required for camera control')
	return invokeTauri<TetherCameraState>('tether_set_setting', { key, value })
}

export async function triggerTetherAutofocus(): Promise<void> {
	if (virtualCam.connected) return
	if (!isTauriRuntime()) return
	await invokeTauri<void>('tether_trigger_af')
}

export async function focusTetherCameraAt(nx: number, ny: number): Promise<void> {
	const clampedX = Math.max(0.02, Math.min(0.98, nx))
	const clampedY = Math.max(0.02, Math.min(0.98, ny))
	if (virtualCam.connected) {
		virtualCam.focusPoint = { nx: clampedX, ny: clampedY }
		return
	}
	if (!isTauriRuntime()) return
	await invokeTauri<void>('tether_focus_at', { nx: clampedX, ny: clampedY })
}

export async function setTetherLiveViewZoom(
	zoom: 1 | 5 | 10,
	nx?: number,
	ny?: number
): Promise<number> {
	if (virtualCam.connected) {
		virtualCam.liveViewZoom = zoom
		return zoom
	}
	if (!isTauriRuntime()) return 1
	return invokeTauri<number>('tether_set_liveview_zoom', {
		zoom,
		nx: nx ?? null,
		ny: ny ?? null
	})
}

export async function toggleTetherLiveView(enabled: boolean): Promise<boolean> {
	if (virtualCam.connected) {
		virtualCam.liveViewActive = enabled
		return enabled
	}
	if (!isTauriRuntime()) return false
	return invokeTauri<boolean>('tether_toggle_liveview', { enabled })
}

export async function fetchTetherLiveViewFrameUrl(): Promise<string | null> {
	if (virtualCam.connected) {
		if (!virtualCam.liveViewActive) return null
		return renderVirtualFrameDataUrl(960, 640)
	}
	if (!isTauriRuntime()) return null
	const raw = await invokeTauri<ArrayBuffer | Uint8Array | number[]>('tether_liveview_frame')
	const bytes =
		raw instanceof Uint8Array
			? raw
			: raw instanceof ArrayBuffer
				? new Uint8Array(raw)
				: new Uint8Array(raw)
	if (bytes.byteLength === 0) return null
	const copy = new Uint8Array(bytes.byteLength)
	copy.set(bytes)
	const blob = new Blob([copy.buffer], { type: 'image/jpeg' })
	return URL.createObjectURL(blob)
}

export async function captureTetherShot(
	downloadFolderPath: string | null,
	autoAf = true
): Promise<TetherCaptureResult> {
	if (virtualCam.connected) {
		const seq = String(virtualCam.shotSeq++).padStart(4, '0')
		virtualCam.shotsRemaining = Math.max(0, virtualCam.shotsRemaining - 1)
		const name = `IMG_SIM_${seq}.JPG`
		const dataUrl = renderVirtualFrameDataUrl(1200, 800, name)
		return {
			savedFiles: [],
			message: `Captured ${name} (Virtual Demo)`,
			virtualDataUrl: dataUrl,
			virtualName: name
		}
	}
	if (!isTauriRuntime()) {
		throw new Error('Desktop app required for physical camera capture')
	}
	return invokeTauri<TetherCaptureResult>('tether_capture', {
		downloadFolder: downloadFolderPath,
		autoAf
	})
}

export async function pollTetherNewShots(downloadFolderPath: string): Promise<TetherSavedFile[]> {
	if (virtualCam.connected || !isTauriRuntime()) return []
	return invokeTauri<TetherSavedFile[]>('tether_poll_new_shots', {
		downloadFolder: downloadFolderPath
	})
}
