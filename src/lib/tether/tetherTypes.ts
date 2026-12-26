// Camera Tethering Canonical Types
// --------------------------------
// Shared contracts between Tauri Rust backend (Canon CCAPI + SSDP + gphoto2 USB-PTP + Windows PnP),
// browser virtual demo camera, tetherStore, and ShootSessionPanel Tether Deck UI.

export type TetherTransport =
	'canon-ccapi' | 'wpd-usb' | 'gphoto2-usb' | 'usb-detected' | 'virtual-demo'

export type TetherSettingKey =
	| 'shootingMode'
	| 'av'
	| 'tv'
	| 'iso'
	| 'exposure'
	| 'wb'
	| 'colorTemp'
	| 'drive'
	| 'metering'
	| 'pictureStyle'
	| 'quality'

export interface TetherCameraDevice {
	id: string
	name: string
	manufacturer: string
	transport: TetherTransport
	endpoint: string
	controllable: boolean
	hint?: string | null
}

export interface TetherSettingControl {
	value: string
	ability: string[]
	writable?: boolean
}

export interface TetherCameraSettings {
	shootingMode?: TetherSettingControl | null
	av?: TetherSettingControl | null
	tv?: TetherSettingControl | null
	iso?: TetherSettingControl | null
	exposure?: TetherSettingControl | null
	wb?: TetherSettingControl | null
	colorTemp?: TetherSettingControl | null
	drive?: TetherSettingControl | null
	metering?: TetherSettingControl | null
	pictureStyle?: TetherSettingControl | null
	quality?: TetherSettingControl | null
}

export interface TetherCameraState {
	connected: boolean
	device: TetherCameraDevice | null
	firmware?: string | null
	lens?: string | null
	batteryLevel?: string | null
	batteryQuality?: string | null
	shotsRemaining?: number | null
	liveViewActive: boolean
	liveViewZoom?: number
	settings: TetherCameraSettings
}

export interface TetherSavedFile {
	path: string
	name: string
	mime: string
	size: number
	lastModifiedMs: number
}

export interface TetherCaptureResult {
	savedFiles: TetherSavedFile[]
	message: string
	/** Set by Virtual Demo Camera when running without a physical body or Tauri folder. */
	virtualDataUrl?: string
	virtualName?: string
}

export const EMPTY_TETHER_STATE: TetherCameraState = {
	connected: false,
	device: null,
	firmware: null,
	lens: null,
	batteryLevel: null,
	batteryQuality: null,
	shotsRemaining: null,
	liveViewActive: false,
	settings: {}
}
