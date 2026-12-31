// Platform Shortcut Formatter & Cross-OS Key Matching
// ---------------------------------------------------
// Description: Formats keyboard shortcut labels with ⌘/⌥/⇧/⌫ on macOS and Ctrl/Alt/Shift/Del
// elsewhere, plus e.code-aware matchers fixing macOS Option-layer glyphs and AZERTY digits.

export function isMacPlatform(): boolean {
	if (typeof navigator === 'undefined') return false
	const ua = navigator.userAgent || ''
	const plat = (navigator as Navigator & { platform?: string }).platform || ''
	return /Mac|iPhone|iPad|iPod/i.test(plat || ua)
}

export function formatShortcut(combo: string, forceMac?: boolean): string {
	const isMac = forceMac ?? isMacPlatform()
	if (!isMac) return combo
	return combo
		.replace(/\bCtrl\/Cmd\s*\+\s*/gi, '⌘')
		.replace(/\bCmd\s*\+\s*/gi, '⌘')
		.replace(/\bCtrl\+/gi, '⌘')
		.replace(/\bAlt\+/gi, '⌥')
		.replace(/\bShift\+/gi, '⇧')
		.replace(/\bDelete\b/gi, '⌫')
		.replace(/\bDel\b/g, '⌫')
}

export interface KeyLikeEvent {
	key: string
	code?: string
}

/**
 * Matches a logical key OR physical `e.code` so shortcuts holding `Option` (`Alt`) on macOS
 * (where `e.key` mutates into `∑`, `Dead`, `ç`, `©`, `ƒ`, `¥`, etc.) and international layouts
 * (AZERTY digits/brackets) trigger reliably across Windows, macOS, and Linux.
 */
export function matchesKeyOrCode(e: KeyLikeEvent, keyLower: string, code: string): boolean {
	if (e.key && e.key.toLowerCase() === keyLower) return true
	return Boolean(e.code && e.code === code)
}

/**
 * Extracts digit `'0'`..`'9'` from either `e.key` or physical `Digit0`..`Digit9` / `Numpad0`..`Numpad9`
 * so top-row opacity/brush hotkeys work seamlessly on French AZERTY laptops without holding Shift.
 */
export function getDigitFromKeyboardEvent(e: KeyLikeEvent): string | null {
	if (e.key && /^[0-9]$/.test(e.key)) return e.key
	if (e.code) {
		const m = /^(?:Digit|Numpad)([0-9])$/.exec(e.code)
		if (m) return m[1]!
	}
	return null
}

/**
 * Pointer-click multi-select modifier (`Cmd+Click` on macOS, `Ctrl+Click` on Windows/Linux),
 * avoiding collision with macOS's system `Ctrl+Click` context-menu gesture.
 */
export function isPrimaryClickModifier(
	e: { ctrlKey: boolean; metaKey: boolean },
	forceMac?: boolean
): boolean {
	const isMac = forceMac ?? isMacPlatform()
	return isMac ? e.metaKey : e.ctrlKey
}
