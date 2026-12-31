// Application Version Single Source of Truth
// ------------------------------------------
// Description: Exposes the canonical release version injected at build time from package.json
// via Vite `define.__IMAGELAB_VERSION__`, with safe fallback for direct Node test execution.

declare const __IMAGELAB_VERSION__: string | undefined

export const APP_VERSION: string =
	typeof __IMAGELAB_VERSION__ === 'string' && __IMAGELAB_VERSION__.trim().length > 0
		? __IMAGELAB_VERSION__
		: '0.1.0'

/**
 * Formats a human-readable release badge (`0.1.0` -> `v0.1.0`, `0.1.0-alpha.1` -> `Alpha 0.1.0-alpha.1`).
 */
export function formatVersionDisplay(version: string = APP_VERSION): string {
	const clean = version.trim().replace(/^v/i, '')
	if (clean.includes('-alpha')) return `Alpha ${clean}`
	if (clean.includes('-beta')) return `Beta ${clean}`
	if (clean.includes('-rc')) return `RC ${clean}`
	return `v${clean}`
}
