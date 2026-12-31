// Supported Studio Locales & Browser Auto-Detection
// --------------------------------------------------
// Description: Canonical metadata for ImageLab's 9 supported languages
// (English, Simplified Chinese, Japanese, French, Italian, Spanish, German,
// Korean, Brazilian Portuguese) with native endonyms and BCP-47 normalization.

export const SUPPORTED_LOCALES = ['en', 'zh-CN', 'ja', 'fr', 'it', 'es', 'de', 'ko', 'pt'] as const

export type LocaleId = (typeof SUPPORTED_LOCALES)[number]

export interface LocaleMeta {
	id: LocaleId
	nativeName: string
	englishName: string
	bcp47: string
}

export const LOCALE_LIST: readonly LocaleMeta[] = [
	{ id: 'en', nativeName: 'English', englishName: 'English', bcp47: 'en' },
	{ id: 'zh-CN', nativeName: '简体中文', englishName: 'Chinese (Simplified)', bcp47: 'zh-CN' },
	{ id: 'ja', nativeName: '日本語', englishName: 'Japanese', bcp47: 'ja' },
	{ id: 'fr', nativeName: 'Français', englishName: 'French', bcp47: 'fr' },
	{ id: 'it', nativeName: 'Italiano', englishName: 'Italian', bcp47: 'it' },
	{ id: 'es', nativeName: 'Español', englishName: 'Spanish', bcp47: 'es' },
	{ id: 'de', nativeName: 'Deutsch', englishName: 'German', bcp47: 'de' },
	{ id: 'ko', nativeName: '한국어', englishName: 'Korean', bcp47: 'ko' },
	{ id: 'pt', nativeName: 'Português (Brasil)', englishName: 'Portuguese (Brazil)', bcp47: 'pt-BR' }
]

const LOCALE_SET = new Set<string>(SUPPORTED_LOCALES)

export function isSupportedLocale(value: unknown): value is LocaleId {
	return typeof value === 'string' && LOCALE_SET.has(value)
}

/**
 * Normalizes any BCP-47 language tag (e.g. 'zh-Hans-CN', 'pt-BR', 'ja-JP', 'fr-CA')
 * into one of ImageLab's 9 canonical LocaleId values, or null if unsupported.
 */
export function normalizeLocale(raw: string | null | undefined): LocaleId | null {
	if (!raw || typeof raw !== 'string') return null
	const trimmed = raw.trim().replace(/_/g, '-')
	if (!trimmed) return null
	if (isSupportedLocale(trimmed)) return trimmed

	const lower = trimmed.toLowerCase()
	if (
		lower === 'zh' ||
		lower.startsWith('zh-cn') ||
		lower.startsWith('zh-hans') ||
		lower.startsWith('zh-sg')
	) {
		return 'zh-CN'
	}
	// Fallback Chinese tags (e.g. zh-TW/zh-HK) also map cleanly to Simplified Chinese when no Traditional pack exists
	if (lower.startsWith('zh-')) return 'zh-CN'

	const base = lower.split('-')[0]
	if (base === 'en') return 'en'
	if (base === 'ja') return 'ja'
	if (base === 'fr') return 'fr'
	if (base === 'it') return 'it'
	if (base === 'es') return 'es'
	if (base === 'de') return 'de'
	if (base === 'ko') return 'ko'
	if (base === 'pt') return 'pt'
	return null
}

/** Detects the best matching supported locale from browser/OS language preferences. */
export function detectBrowserLocale(preferredLanguages?: readonly string[] | null): LocaleId {
	const candidates: string[] = []
	if (Array.isArray(preferredLanguages)) {
		candidates.push(...preferredLanguages)
	} else if (typeof navigator !== 'undefined') {
		if (Array.isArray(navigator.languages)) candidates.push(...navigator.languages)
		if (navigator.language) candidates.push(navigator.language)
	}
	for (const tag of candidates) {
		const normalized = normalizeLocale(tag)
		if (normalized) return normalized
	}
	return 'en'
}

export function getLocaleBcp47(locale: LocaleId): string {
	return LOCALE_LIST.find((l) => l.id === locale)?.bcp47 ?? 'en'
}

export function applyDocumentLang(locale: LocaleId): void {
	if (typeof document === 'undefined') return
	document.documentElement.lang = getLocaleBcp47(locale)
}
