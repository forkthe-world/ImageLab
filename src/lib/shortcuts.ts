// Platform Shortcut Formatter
// ---------------------------
// Description: Formats keyboard shortcut labels with ⌘/⌥/⇧ on macOS and Ctrl/Alt/Shift elsewhere.

export function isMacPlatform(): boolean {
	if (typeof navigator === 'undefined') return false
	const ua = navigator.userAgent || ''
	const plat = (navigator as Navigator & { platform?: string }).platform || ''
	return /Mac|iPhone|iPad|iPod/i.test(plat || ua)
}

export function formatShortcut(combo: string): string {
	if (!isMacPlatform()) return combo
	return combo
		.replace(/\bCtrl\/Cmd\s*\+\s*/gi, '⌘')
		.replace(/\bCtrl\+/gi, '⌘')
		.replace(/\bAlt\+/gi, '⌥')
		.replace(/\bShift\+/gi, '⇧')
}
