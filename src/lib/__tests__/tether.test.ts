import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
	captureTetherShot,
	connectTetherCamera,
	disconnectTetherCamera,
	focusTetherCameraAt,
	formatQualityValue,
	formatTetherOptionLabel,
	getTetherCameraState,
	setTetherCameraSetting,
	setTetherLiveViewZoom,
	toggleTetherLiveView
} from '../tether/tetherClient'

describe('tetherClient — Camera Tether Lifecycle & Virtual Demo Camera', () => {
	it('formats CCAPI raw|jpeg quality pairs, Kelvin, Metering, Style, and WB/Drive labels cleanly', () => {
		assert.equal(formatQualityValue('raw|none'), 'RAW')
		assert.equal(formatQualityValue('none|large_fine'), 'JPG L')
		assert.equal(formatQualityValue('raw|large_fine'), 'RAW + JPG L')
		assert.equal(formatQualityValue('craw|large_fine'), 'cRAW + JPG L')
		assert.equal(formatQualityValue('RAW (raw) + JPEG (large_fine)'), 'RAW + JPG L')
		assert.equal(formatTetherOptionLabel('wb', 'whitefluorescent'), 'Fluorescent')
		assert.equal(formatTetherOptionLabel('drive', 'self_2sec'), '2s Timer')
		assert.equal(formatTetherOptionLabel('colorTemp', '5600'), '5600K')
		assert.equal(formatTetherOptionLabel('metering', 'center_weighted'), 'Center-Wt.')
		assert.equal(formatTetherOptionLabel('pictureStyle', 'finedetail'), 'Fine Detail')
	})

	it('connects virtual demo camera, updates dials/mode/kelvin/focus/zoom, captures, and disconnects', async () => {
		const initial = await connectTetherCamera('virtual-demo', 'virtual://demo')
		assert.equal(initial.connected, true)
		assert.equal(initial.device?.transport, 'virtual-demo')
		assert.equal(initial.settings.shootingMode?.value, 'M')
		assert.equal(initial.settings.av?.value, 'f2.8')
		assert.equal(initial.settings.tv?.value, '1/250')
		assert.equal(initial.settings.iso?.value, '200')
		const shotsBefore = initial.shotsRemaining ?? 0

		// Mode switch auto-detects writable dials (Av locks Tv, Fv unlocks both)
		const avMode = await setTetherCameraSetting('shootingMode', 'Av')
		assert.equal(avMode.settings.shootingMode?.value, 'Av')
		assert.equal(avMode.settings.av?.writable, true)
		assert.equal(avMode.settings.tv?.writable, false)

		const fvMode = await setTetherCameraSetting('shootingMode', 'Fv')
		assert.equal(fvMode.settings.av?.writable, true)
		assert.equal(fvMode.settings.tv?.writable, true)

		// Kelvin update automatically switches WB to colortemp
		const kelvinUpdated = await setTetherCameraSetting('colorTemp', '6500')
		assert.equal(kelvinUpdated.settings.colorTemp?.value, '6500')
		assert.equal(kelvinUpdated.settings.wb?.value, 'colortemp')

		const updatedAv = await setTetherCameraSetting('av', 'f1.4')
		assert.equal(updatedAv.settings.av?.value, 'f1.4')

		const updatedIso = await setTetherCameraSetting('iso', '800')
		assert.equal(updatedIso.settings.iso?.value, '800')

		const updatedQuality = await setTetherCameraSetting('quality', 'raw|none')
		assert.equal(updatedQuality.settings.quality?.value, 'RAW')

		const lvOn = await toggleTetherLiveView(true)
		assert.equal(lvOn, true)

		await focusTetherCameraAt(0.35, 0.42)
		const zoom5 = await setTetherLiveViewZoom(5, 0.35, 0.42)
		assert.equal(zoom5, 5)

		const shot = await captureTetherShot(null, true)
		assert.ok(shot.virtualName?.startsWith('IMG_SIM_'))
		assert.match(shot.message, /Virtual Demo/)

		const afterCapture = await getTetherCameraState()
		assert.equal(afterCapture.shotsRemaining, shotsBefore - 1)
		assert.equal(afterCapture.liveViewActive, true)
		assert.equal(afterCapture.liveViewZoom, 5)

		await disconnectTetherCamera()
		const afterDisconnect = await getTetherCameraState()
		assert.equal(afterDisconnect.connected, false)
		assert.equal(afterDisconnect.device, null)
	})
})
