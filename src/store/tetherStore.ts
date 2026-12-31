// Camera Tethering Zustand Store
// ------------------------------
// Manages camera discovery (Canon CCAPI SSDP + USB PnP + gphoto2), active camera session,
// exposure/quality controls, live view polling loop, remote shutter capture, and automatic
// ingestion of newly captured shots straight into the active Shoot Folder & darkroom canvas.

import { create } from 'zustand'
import {
	captureTetherShot,
	connectTetherCamera,
	disconnectTetherCamera,
	discoverTetherCameras,
	fetchTetherLiveViewFrameUrl,
	focusTetherCameraAt,
	getTetherCameraState,
	pollTetherNewShots,
	setTetherCameraSetting,
	setTetherLiveViewZoom,
	toggleTetherLiveView,
	triggerTetherAutofocus
} from '../lib/tether/tetherClient'
import {
	EMPTY_TETHER_STATE,
	type TetherCameraDevice,
	type TetherCameraState,
	type TetherSettingKey,
	type TetherTransport
} from '../lib/tether/tetherTypes'
import { useShootStore } from './shootStore'
import { useStudioStore } from './studioStore'

const LAST_CCAPI_IP_KEY = 'imagelab.tether.lastCcapiIp.v1'

function loadLastCcapiIp(): string {
	try {
		return localStorage.getItem(LAST_CCAPI_IP_KEY) || '192.168.1.2:8080'
	} catch {
		return '192.168.1.2:8080'
	}
}

function saveLastCcapiIp(ip: string): void {
	try {
		localStorage.setItem(LAST_CCAPI_IP_KEY, ip)
	} catch {
		// ignore storage failures
	}
}

let liveViewTimer: ReturnType<typeof setTimeout> | null = null
let liveViewInFlight = false
let liveViewLoopActive = false
let shotPollTimer: ReturnType<typeof setInterval> | null = null
let shotPollInFlight = false
let lastObjectUrl: string | null = null

function clearLiveViewLoop() {
	liveViewLoopActive = false
	if (liveViewTimer) {
		clearTimeout(liveViewTimer)
		liveViewTimer = null
	}
	liveViewInFlight = false
}

function clearShotPollLoop() {
	if (shotPollTimer) {
		clearInterval(shotPollTimer)
		shotPollTimer = null
	}
	shotPollInFlight = false
}

function revokeLastLiveViewUrl() {
	if (lastObjectUrl && lastObjectUrl.startsWith('blob:')) {
		URL.revokeObjectURL(lastObjectUrl)
	}
	lastObjectUrl = null
}

export interface TetherStoreState {
	devices: TetherCameraDevice[]
	discovering: boolean
	connecting: boolean
	capturing: boolean
	focusing: boolean
	updatingKey: TetherSettingKey | null
	cameraState: TetherCameraState
	ccapiIp: string
	autoAfOnCapture: boolean
	liveViewFrameUrl: string | null
	showLiveViewGrid: boolean
	ghostOpacity: number
	focusPoint: { nx: number; ny: number } | null
	lastError: string | null

	setCcapiIp: (ip: string) => void
	setAutoAfOnCapture: (v: boolean) => void
	setShowLiveViewGrid: (v: boolean) => void
	setGhostOpacity: (v: number) => void
	clearError: () => void
	discoverCameras: () => Promise<void>
	connectDevice: (transport: TetherTransport, endpoint: string) => Promise<boolean>
	connectByCcapiIp: (ip?: string) => Promise<boolean>
	connectVirtualDemo: () => Promise<boolean>
	disconnect: () => Promise<void>
	refreshState: () => Promise<void>
	setSetting: (key: TetherSettingKey, value: string) => Promise<void>
	triggerAf: () => Promise<void>
	focusAt: (nx: number, ny: number) => Promise<void>
	setLiveView: (enabled: boolean, opts?: { takeoverStage?: boolean }) => Promise<void>
	setLiveViewZoom: (zoom: 1 | 5 | 10) => Promise<void>
	captureShot: () => Promise<void>
}

function formatTetherError(err: unknown, fallback: string): string {
	if (typeof err === 'string' && err.trim().length > 0) return err
	if (err instanceof Error && err.message.trim().length > 0) return err.message
	return fallback
}

export const useTetherStore = create<TetherStoreState>((set, get) => {
	let pollCycle = 0
	const startShotPolling = () => {
		clearShotPollLoop()
		pollCycle = 0
		shotPollTimer = setInterval(async () => {
			const st = get()
			if (
				!st.cameraState.connected ||
				shotPollInFlight ||
				liveViewInFlight ||
				st.capturing ||
				st.focusing ||
				st.updatingKey
			) {
				return
			}
			shotPollInFlight = true
			pollCycle += 1
			try {
				const shootSt = useShootStore.getState()
				const nativeFolder = shootSt.dirHandle?.nativeFolderPath ?? null
				// During active Live View, poll physical-shutter events every 3rd cycle so EVF stays smooth
				if (nativeFolder && (!st.cameraState.liveViewActive || pollCycle % 3 === 0)) {
					const downloaded = await pollTetherNewShots(nativeFolder)
					if (downloaded.length > 0) {
						await shootSt.refreshFolder(true)
						useStudioStore
							.getState()
							.showToast(`Tethered: ${downloaded[downloaded.length - 1]!.name}`, 'success')
					}
				}
				// Periodically sync camera state when idle so physical mode/dial turns auto-update the UI
				if (
					pollCycle % 3 === 0 &&
					!st.cameraState.liveViewActive &&
					!get().updatingKey &&
					!get().capturing
				) {
					const synced = await getTetherCameraState()
					if (synced.connected) {
						set({ cameraState: synced })
					}
				}
			} catch {
				// transient poll error ignored
			} finally {
				shotPollInFlight = false
			}
		}, 1400)
	}

	const startLiveViewPolling = () => {
		clearLiveViewLoop()
		liveViewLoopActive = true
		const schedule = (delayMs: number) => {
			if (!liveViewLoopActive) return
			liveViewTimer = setTimeout(() => void tick(), delayMs)
		}
		let consecutiveErrors = 0
		const tick = async () => {
			if (!liveViewLoopActive) return
			const st = get()
			if (!st.cameraState.liveViewActive) {
				clearLiveViewLoop()
				return
			}
			// Pause Live View traffic immediately while capturing, focusing, or changing dials
			if (liveViewInFlight || st.capturing || st.focusing || st.updatingKey) {
				schedule(120)
				return
			}
			liveViewInFlight = true
			try {
				const url = await fetchTetherLiveViewFrameUrl()
				consecutiveErrors = 0
				if (url && liveViewLoopActive && get().cameraState.liveViewActive) {
					revokeLastLiveViewUrl()
					lastObjectUrl = url
					set({ liveViewFrameUrl: url })
				}
			} catch (err) {
				consecutiveErrors += 1
				if (consecutiveErrors === 5) {
					set({ lastError: formatTetherError(err, 'Live View frame read failed') })
				}
			} finally {
				liveViewInFlight = false
				schedule(95)
			}
		}
		void tick()
	}

	return {
		devices: [],
		discovering: false,
		connecting: false,
		capturing: false,
		focusing: false,
		updatingKey: null,
		cameraState: { ...EMPTY_TETHER_STATE },
		ccapiIp: loadLastCcapiIp(),
		autoAfOnCapture: true,
		liveViewFrameUrl: null,
		showLiveViewGrid: true,
		ghostOpacity: 0,
		focusPoint: null,
		lastError: null,

		setCcapiIp: (ccapiIp) => {
			saveLastCcapiIp(ccapiIp)
			set({ ccapiIp })
		},
		setAutoAfOnCapture: (autoAfOnCapture) => set({ autoAfOnCapture }),
		setShowLiveViewGrid: (showLiveViewGrid) => set({ showLiveViewGrid }),
		setGhostOpacity: (ghostOpacity) =>
			set({ ghostOpacity: Math.max(0, Math.min(0.75, ghostOpacity)) }),
		clearError: () => set({ lastError: null }),

		discoverCameras: async () => {
			set({ discovering: true, lastError: null })
			try {
				const devices = await discoverTetherCameras()
				set({ devices, discovering: false })
				if (devices.length === 0) {
					useStudioStore
						.getState()
						.showToast('No cameras auto-detected — enter Canon CCAPI IP or plug in via USB', 'info')
				}
			} catch (err) {
				set({
					discovering: false,
					lastError: formatTetherError(err, 'Camera discovery failed')
				})
			}
		},

		connectDevice: async (transport, endpoint) => {
			set({ connecting: true, lastError: null })
			try {
				const cameraState = await connectTetherCamera(transport, endpoint)
				set({ cameraState, connecting: false, focusPoint: null })
				if (transport !== 'virtual-demo') {
					// Automatically bind a dated Shoot Session folder if none is open yet (zero manual clicks)
					await useShootStore.getState().ensureAutoSessionFolder(cameraState.device?.name)
				}
				if (transport === 'canon-ccapi' || transport === 'wpd-usb') {
					startShotPolling()
				}
				useStudioStore
					.getState()
					.showToast(`Connected: ${cameraState.device?.name ?? 'Camera'}`, 'success')
				return true
			} catch (err) {
				set({
					connecting: false,
					lastError: formatTetherError(err, 'Failed to connect to camera')
				})
				return false
			}
		},

		connectByCcapiIp: async (overrideIp) => {
			const ip = (overrideIp ?? get().ccapiIp).trim()
			if (!ip) {
				set({ lastError: 'Enter camera IP (e.g. 192.168.1.2:8080)' })
				return false
			}
			saveLastCcapiIp(ip)
			set({ ccapiIp: ip })
			return get().connectDevice('canon-ccapi', ip)
		},

		connectVirtualDemo: async () => get().connectDevice('virtual-demo', 'virtual://demo'),

		disconnect: async () => {
			clearLiveViewLoop()
			clearShotPollLoop()
			revokeLastLiveViewUrl()
			try {
				await disconnectTetherCamera()
			} catch {
				// ignore disconnect errors
			}
			set({
				cameraState: { ...EMPTY_TETHER_STATE },
				liveViewFrameUrl: null,
				focusPoint: null,
				lastError: null
			})
			const studio = useStudioStore.getState()
			if (studio.shootStageMode === 'liveview') {
				studio.setShootStageMode('loupe')
			}
			studio.showToast('Camera disconnected', 'info')
		},

		refreshState: async () => {
			if (!get().cameraState.connected) return
			try {
				const cameraState = await getTetherCameraState()
				set({ cameraState })
			} catch (err) {
				set({ lastError: formatTetherError(err, 'Failed reading camera state') })
			}
		},

		setSetting: async (key, value) => {
			set({ updatingKey: key, lastError: null })
			try {
				const cameraState = await setTetherCameraSetting(key, value)
				set({ cameraState, updatingKey: null })
				if (cameraState.liveViewActive && cameraState.device?.transport === 'virtual-demo') {
					const frame = await fetchTetherLiveViewFrameUrl()
					if (frame) set({ liveViewFrameUrl: frame })
				}
			} catch (err) {
				set({
					updatingKey: null,
					lastError: formatTetherError(err, `Failed setting ${key}`)
				})
			}
		},

		triggerAf: async () => {
			set({ focusing: true, lastError: null })
			try {
				await triggerTetherAutofocus()
				useStudioStore.getState().showToast('Autofocus locked', 'info')
			} catch (err) {
				set({ lastError: formatTetherError(err, 'Autofocus failed') })
			} finally {
				set({ focusing: false })
			}
		},

		focusAt: async (nx, ny) => {
			const clamped = {
				nx: Math.max(0.02, Math.min(0.98, nx)),
				ny: Math.max(0.02, Math.min(0.98, ny))
			}
			set({ focusPoint: clamped, focusing: true, lastError: null })
			try {
				await focusTetherCameraAt(clamped.nx, clamped.ny)
			} catch (err) {
				set({ lastError: formatTetherError(err, 'Focus point failed') })
			} finally {
				set({ focusing: false })
			}
		},

		setLiveView: async (enabled, opts) => {
			set({ lastError: null })
			try {
				const active = await toggleTetherLiveView(enabled)
				set((s) => ({
					cameraState: {
						...s.cameraState,
						liveViewActive: active,
						liveViewZoom: active ? (s.cameraState.liveViewZoom ?? 1) : 1
					},
					...(active ? {} : { liveViewFrameUrl: null })
				}))
				const studio = useStudioStore.getState()
				if (active) {
					startLiveViewPolling()
					if (opts?.takeoverStage !== false) {
						studio.setShootStageMode('liveview')
					}
				} else {
					clearLiveViewLoop()
					revokeLastLiveViewUrl()
					if (studio.shootStageMode === 'liveview') {
						studio.setShootStageMode('loupe')
					}
				}
			} catch (err) {
				set({ lastError: formatTetherError(err, 'Live View failed') })
			}
		},

		setLiveViewZoom: async (zoom) => {
			const fp = get().focusPoint
			try {
				const actual = await setTetherLiveViewZoom(zoom, fp?.nx, fp?.ny)
				set((s) => ({
					cameraState: { ...s.cameraState, liveViewZoom: actual }
				}))
			} catch (err) {
				set({ lastError: formatTetherError(err, 'Live View zoom failed') })
			}
		},

		captureShot: async () => {
			if (get().capturing || !get().cameraState.connected) return
			set({ capturing: true, lastError: null })
			try {
				const shootSt = useShootStore.getState()
				if (
					get().cameraState.device?.transport !== 'virtual-demo' &&
					!shootSt.dirHandle?.nativeFolderPath
				) {
					await shootSt.ensureAutoSessionFolder(get().cameraState.device?.name)
				}
				const latestShoot = useShootStore.getState()
				const nativeFolder = latestShoot.dirHandle?.nativeFolderPath ?? null
				const res = await captureTetherShot(nativeFolder, get().autoAfOnCapture)
				if (res.virtualDataUrl && res.virtualName) {
					const studio = useStudioStore.getState()
					const cam = get().cameraState
					const avRaw = cam.settings.av?.value?.replace(/^f\/?/i, '')
					const avNum = avRaw ? Number.parseFloat(avRaw) : Number.NaN
					const isoNum = cam.settings.iso?.value
						? Number.parseInt(cam.settings.iso.value, 10)
						: Number.NaN
					const shotId = useShootStore.getState().ingestVirtualTetherShot({
						name: res.virtualName,
						dataUrl: res.virtualDataUrl,
						exif: {
							make: cam.device?.manufacturer,
							model: cam.device?.name,
							lens: cam.lens ?? undefined,
							shutterSpeed: cam.settings.tv?.value,
							aperture: Number.isFinite(avNum) ? avNum : undefined,
							iso: Number.isFinite(isoNum) ? isoNum : undefined
						}
					})
					if (studio.workspaceMode !== 'shoot') {
						studio.addRasterLayer({
							name: res.virtualName,
							srcDataUrl: res.virtualDataUrl,
							width: 1200,
							height: 800
						})
					} else if (
						studio.shootStageMode !== 'liveview' &&
						useShootStore.getState().autoSelectNewest
					) {
						void useShootStore.getState().openShootItem(shotId)
					}
					studio.showToast(res.message, 'success')
				} else if (res.savedFiles.length > 0 && nativeFolder) {
					await latestShoot.refreshFolder(true)
					useStudioStore.getState().showToast(res.message, 'success')
				} else {
					useStudioStore.getState().showToast(res.message, 'info')
				}
				const nextState = await getTetherCameraState()
				set({ cameraState: nextState, capturing: false })
			} catch (err) {
				set({
					capturing: false,
					lastError: formatTetherError(err, 'Shutter capture failed')
				})
			}
		}
	}
})
