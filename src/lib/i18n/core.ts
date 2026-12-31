// Pure 9-Locale i18n Core Runtime (Zero React / Zero Store Dependencies)
// ----------------------------------------------------------------------
// Description: Synchronous English source + lazy code-split packs for zh-CN, ja, fr,
// it, es, de, ko, pt. Safe to import from pure src/lib/ modules and Node unit tests
// without pulling React, Zustand, or axios into the module graph.

import { en, type I18nKey } from './en'
import {
	applyDocumentLang,
	detectBrowserLocale,
	getLocaleBcp47,
	isSupportedLocale,
	LOCALE_LIST,
	normalizeLocale,
	SUPPORTED_LOCALES,
	type LocaleId,
	type LocaleMeta
} from './locales'

export type { I18nKey, LocaleId, LocaleMeta }
export {
	applyDocumentLang,
	detectBrowserLocale,
	getLocaleBcp47,
	isSupportedLocale,
	LOCALE_LIST,
	normalizeLocale,
	SUPPORTED_LOCALES
}

export interface LocalePack {
	dict: Record<I18nKey, string>
	phrases: Record<string, string>
}

const packCache: Partial<Record<LocaleId, LocalePack>> = {
	en: { dict: en, phrases: {} }
}

const inFlightLoads: Partial<Record<LocaleId, Promise<LocalePack>>> = {}
const listeners = new Set<() => void>()
let packVersion = 0

// Reverse index from exact English value in `en.ts` -> I18nKey so `tr('Cancel')`,
// `tr('Opacity')`, `tr('Apply')`, etc. reuse existing typed translations automatically.
const enValueToKey = new Map<string, I18nKey>()
for (const [k, v] of Object.entries(en) as Array<[I18nKey, string]>) {
	if (!enValueToKey.has(v)) enValueToKey.set(v, k)
}

function notifyListeners(): void {
	packVersion++
	for (const cb of listeners) cb()
}

export function subscribeI18n(cb: () => void): () => void {
	listeners.add(cb)
	return () => listeners.delete(cb)
}

export function getI18nSnapshot(): number {
	return packVersion
}

async function importLocalePack(locale: Exclude<LocaleId, 'en'>): Promise<LocalePack> {
	switch (locale) {
		case 'fr':
			return (await import('./packs/fr')).default
		case 'zh-CN':
			return (await import('./packs/zh-CN')).default
		case 'ja':
			return (await import('./packs/ja')).default
		case 'it':
			return (await import('./packs/it')).default
		case 'es':
			return (await import('./packs/es')).default
		case 'de':
			return (await import('./packs/de')).default
		case 'ko':
			return (await import('./packs/ko')).default
		case 'pt':
			return (await import('./packs/pt')).default
	}
}

/** Registers a pre-loaded locale pack synchronously (useful in unit tests and SSR). */
export function registerLocalePack(locale: LocaleId, pack: LocalePack): void {
	packCache[locale] = pack
	notifyListeners()
}

/** Ensures the lazy bundle for `locale` is fetched, cached, and reactive subscribers notified. */
export function ensureLocaleLoaded(locale: LocaleId): Promise<LocalePack> {
	const cached = packCache[locale]
	if (cached) return Promise.resolve(cached)
	if (locale === 'en') return Promise.resolve(packCache.en!)

	const existing = inFlightLoads[locale]
	if (existing) return existing

	const promise = importLocalePack(locale)
		.then((pack) => {
			packCache[locale] = pack
			delete inFlightLoads[locale]
			notifyListeners()
			return pack
		})
		.catch(() => {
			delete inFlightLoads[locale]
			return packCache.en!
		})
	inFlightLoads[locale] = promise
	return promise
}

export function isLocaleLoaded(locale: LocaleId): boolean {
	return Boolean(packCache[locale])
}

function formatTemplate(template: string, vars?: Record<string, string | number>): string {
	if (!vars) return template
	return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) =>
		Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
	)
}

/** Translates a typed `I18nKey` in `locale` (falls back to `en` while lazy chunk loads). */
export function translate(locale: LocaleId, key: I18nKey): string {
	if (locale === 'en') return en[key]
	const pack = packCache[locale]
	if (!pack) {
		void ensureLocaleLoaded(locale)
		return en[key]
	}
	return pack.dict[key] ?? en[key]
}

/**
 * Translates an English UI phrase or template (e.g. `'Outline Stroke'` or `'Delete {name}'`)
 * in `locale`, checking exact phrase dictionary first, then existing `en.ts` key equivalents,
 * and finally falling back to English cleanly.
 */
export function translatePhrase(
	locale: LocaleId,
	text: string,
	vars?: Record<string, string | number>
): string {
	if (!text) return ''
	if (locale === 'en') return formatTemplate(text, vars)
	const pack = packCache[locale]
	if (!pack) {
		void ensureLocaleLoaded(locale)
		return formatTemplate(text, vars)
	}
	const direct = pack.phrases[text]
	if (direct !== undefined) return formatTemplate(direct, vars)

	const existingKey = enValueToKey.get(text)
	if (existingKey && pack.dict[existingKey] !== undefined) {
		return formatTemplate(pack.dict[existingKey], vars)
	}
	return formatTemplate(text, vars)
}
