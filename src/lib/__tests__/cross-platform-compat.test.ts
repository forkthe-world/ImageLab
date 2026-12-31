// Unit Tests — Cross-Platform Compatibility (Windows / macOS / Linux · WebKit / Firefox / Chromium)
// --------------------------------------------------------------------------------------------------
// Description: Verifies macOS Option+ / AZERTY e.code key matching, shortcut symbol formatting
// (⌘/⌥/⇧/⌫), primary click modifier separation, Firefox DOM_DELTA_LINE + trackpad pan/pinch wheel
// normalization, POSIX/Windows path joining, and macOS analog Wacom mouse-typed pressure handling.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { applyGlobalStylusPressure } from '../brush/brushCurves'
import { DEFAULT_GLOBAL_CALIBRATION } from '../brush/brushTypes'
import { formatRuntimeError, joinNativePath } from '../platform'
import {
	formatShortcut,
	getDigitFromKeyboardEvent,
	isPrimaryClickModifier,
	matchesKeyOrCode
} from '../shortcuts'
import {
	computeWheelZoomFactor,
	normalizeWheelDelta
} from '../../components/studio/viewport/viewportGeometry'

test('Cross-Platform — formatShortcut maps Ctrl/Alt/Shift/Del to macOS glyphs & leaves Windows/Linux intact', () => {
	assert.equal(formatShortcut('Ctrl+Shift+E', true), '⌘⇧E')
	assert.equal(formatShortcut('Ctrl+Alt+Shift+E', true), '⌘⌥⇧E')
	assert.equal(formatShortcut('Alt+Del / Ctrl+Del', true), '⌥⌫ / ⌘⌫')
	assert.equal(formatShortcut('Cmd+Shift+H', true), '⌘⇧H')
	assert.equal(formatShortcut('Ctrl+Alt+E', false), 'Ctrl+Alt+E')
	assert.equal(formatShortcut('Alt+Del', false), 'Alt+Del')
})

test('Cross-Platform — matchesKeyOrCode recovers all macOS Option-layer glyphs & AZERTY top-row digits', () => {
	// macOS Option+letter mutates e.key into symbols or 'Dead' while keeping physical e.code
	const macOptionSamples: Array<[string, string, string]> = [
		['∑', 'w', 'KeyW'],
		['Dead', 'e', 'KeyE'],
		['ƒ', 'f', 'KeyF'],
		['ç', 'c', 'KeyC'],
		['©', 'g', 'KeyG'],
		['¥', 'y', 'KeyY'],
		['∆', 'j', 'KeyJ'],
		['∂', 'd', 'KeyD'],
		['¶', '7', 'Digit7'],
		['°', '8', 'Digit8'],
		['Ï', 'f', 'KeyF']
	]
	for (const [mutatedKey, logicalKey, physicalCode] of macOptionSamples) {
		assert.equal(
			matchesKeyOrCode({ key: mutatedKey, code: physicalCode }, logicalKey, physicalCode),
			true,
			`Expected Option+${logicalKey} (${mutatedKey}/${physicalCode}) to match`
		)
	}

	// French AZERTY unshifted top-row digits emit '&', 'é', '"', "'", '(', '-', 'è', '_', 'ç', 'à'
	const azertyRow = ['à', '&', 'é', '"', "'", '(', '-', 'è', '_', 'ç']
	azertyRow.forEach((glyph, idx) => {
		assert.equal(
			getDigitFromKeyboardEvent({ key: glyph, code: `Digit${idx}` }),
			String(idx),
			`AZERTY key '${glyph}' (Digit${idx}) should resolve to '${idx}'`
		)
	})
	assert.equal(getDigitFromKeyboardEvent({ key: '5', code: 'Numpad5' }), '5')
	assert.equal(getDigitFromKeyboardEvent({ key: 'a', code: 'KeyA' }), null)
})

test('Cross-Platform — isPrimaryClickModifier separates macOS Cmd+Click from Ctrl+Click context menu', () => {
	// macOS: Cmd+Click toggles selection, Ctrl+Click opens context menu (must return false!)
	assert.equal(isPrimaryClickModifier({ ctrlKey: false, metaKey: true }, true), true)
	assert.equal(isPrimaryClickModifier({ ctrlKey: true, metaKey: false }, true), false)
	// Windows / Linux: Ctrl+Click toggles selection
	assert.equal(isPrimaryClickModifier({ ctrlKey: true, metaKey: false }, false), true)
	assert.equal(isPrimaryClickModifier({ ctrlKey: false, metaKey: true }, false), false)
})

test('Cross-Platform — normalizeWheelDelta handles Firefox DOM_DELTA_LINE, mouse wheel, trackpad pan & pinch', () => {
	// Firefox discrete wheel tick (deltaMode=1, deltaY=-3 lines -> ~ -99px zoom-in)
	const ff = normalizeWheelDelta({
		deltaX: 0,
		deltaY: -3,
		deltaMode: 1,
		ctrlKey: false,
		metaKey: false,
		altKey: false
	})
	assert.equal(ff.mode, 'wheel-zoom')
	assert.equal(ff.dy, -99)
	const ffZoom = computeWheelZoomFactor(ff.dy, false)
	assert.ok(ffZoom > 1.12 && ffZoom < 1.2, `Expected ~1.15x zoom per Firefox notch, got ${ffZoom}`)

	// Chromium Windows/Linux discrete mouse wheel tick (deltaMode=0, deltaY=100)
	const chromeWheel = normalizeWheelDelta({
		deltaX: 0,
		deltaY: 100,
		deltaMode: 0,
		ctrlKey: false,
		metaKey: false,
		altKey: false
	})
	assert.equal(chromeWheel.mode, 'wheel-zoom')

	// macOS / precision trackpad 2-finger pan (diagonal or fine continuous vertical pixels)
	const trackpadDiag = normalizeWheelDelta({
		deltaX: 12,
		deltaY: -8,
		deltaMode: 0,
		ctrlKey: false,
		metaKey: false,
		altKey: false
	})
	assert.equal(trackpadDiag.mode, 'trackpad-pan')
	assert.equal(trackpadDiag.dx, 12)
	assert.equal(trackpadDiag.dy, -8)

	const trackpadFineVert = normalizeWheelDelta({
		deltaX: 0,
		deltaY: 9,
		deltaMode: 0,
		ctrlKey: false,
		metaKey: false,
		altKey: false
	})
	assert.equal(trackpadFineVert.mode, 'trackpad-pan')

	// Trackpad pinch (ctrlKey=true) -> pinch-zoom
	const pinch = normalizeWheelDelta({
		deltaX: 0,
		deltaY: -14,
		deltaMode: 0,
		ctrlKey: true,
		metaKey: false,
		altKey: false
	})
	assert.equal(pinch.mode, 'pinch-zoom')
})

test('Cross-Platform — joinNativePath honors OS separator even when POSIX paths contain literal backslash', () => {
	assert.equal(
		joinNativePath('/Users/elie/Shoot\\Raw', 'IMG_01.ilb', 'macos'),
		'/Users/elie/Shoot\\Raw/IMG_01.ilb'
	)
	assert.equal(
		joinNativePath('/home/elie/exports/', 'hero.png', 'linux'),
		'/home/elie/exports/hero.png'
	)
	assert.equal(
		joinNativePath('C:\\Users\\elie\\Exports\\', 'hero.png', 'windows'),
		'C:\\Users\\elie\\Exports\\hero.png'
	)
})

test('Cross-Platform — Wacom macOS analog pressure works even when WebKit reports pointerType=mouse', () => {
	// Standard mouse emits 0.5 -> stays 1.0 (full opacity)
	assert.equal(applyGlobalStylusPressure(0.5, 'mouse', DEFAULT_GLOBAL_CALIBRATION), 1)
	// Analog Wacom value (0.22) reported under pointerType='mouse' by macOS WKWebView -> follows curve (< 1)
	const soft = applyGlobalStylusPressure(0.22, 'mouse', DEFAULT_GLOBAL_CALIBRATION)
	assert.ok(
		soft > 0.05 && soft < 0.9,
		`Expected analog macOS Wacom pressure in (0.05, 0.9), got ${soft}`
	)
	// Genuine pen pointerType still works identically
	assert.equal(applyGlobalStylusPressure(0.22, 'pen', DEFAULT_GLOBAL_CALIBRATION), soft)
})

test('Cross-Platform — Tauri CSP allows binary IPC protocol (ipc: & http://ipc.localhost) & formatRuntimeError preserves Rust string errors', () => {
	const tauriConf = JSON.parse(
		readFileSync(resolve(process.cwd(), 'src-tauri/tauri.conf.json'), 'utf8')
	) as { app?: { security?: { csp?: string } } }
	const csp = tauriConf.app?.security?.csp ?? ''
	const connectMatch = csp.match(/connect-src\s+([^;]+)/i)
	assert.ok(connectMatch, 'tauri.conf.json CSP must define connect-src')
	assert.ok(
		connectMatch[1]!.includes('ipc:'),
		`CSP connect-src must include "ipc:" for Tauri custom protocol binary IPC, got: ${connectMatch[1]}`
	)
	assert.ok(
		connectMatch[1]!.includes('http://ipc.localhost'),
		`CSP connect-src must include "http://ipc.localhost" for Windows WebView2 binary IPC, got: ${connectMatch[1]}`
	)

	assert.equal(
		formatRuntimeError('Write access denied for C:\\out.png'),
		'Write access denied for C:\\out.png'
	)
	assert.equal(formatRuntimeError(new Error('Disk full')), 'Disk full')
	assert.equal(formatRuntimeError({ message: 'Permission error' }), 'Permission error')
	assert.equal(formatRuntimeError(null, 'Export failed'), 'Export failed')
})
