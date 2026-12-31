// Multilingual 9-Locale i18n Engine, Auto-Detection & 100% Parity Unit Tests
// --------------------------------------------------------------------------

import assert from 'node:assert/strict'
import test from 'node:test'
import { matchCommands, PALETTE_COMMANDS } from '../commandPalette'
import { en, type I18nKey } from '../i18n/en'
import { ensureLocaleLoaded, isLocaleLoaded, translate, translatePhrase } from '../i18n/core'
import {
	detectBrowserLocale,
	getLocaleBcp47,
	isSupportedLocale,
	LOCALE_LIST,
	normalizeLocale,
	SUPPORTED_LOCALES,
	type LocaleId
} from '../i18n/locales'
import { EN_PHRASES } from '../i18n/phrases/en'

const NON_EN_LOCALES: Exclude<LocaleId, 'en'>[] = [
	'zh-CN',
	'ja',
	'fr',
	'it',
	'es',
	'de',
	'ko',
	'pt'
]

function extractPlaceholders(s: string): string {
	const m = s.match(/\{[a-zA-Z0-9_]+\}/g)
	return m ? [...new Set(m)].sort().join(',') : ''
}

test('SUPPORTED_LOCALES and LOCALE_LIST expose all 9 target locales with native endonyms', () => {
	assert.equal(SUPPORTED_LOCALES.length, 9)
	assert.equal(LOCALE_LIST.length, 9)
	assert.deepEqual(
		[...SUPPORTED_LOCALES],
		['en', 'zh-CN', 'ja', 'fr', 'it', 'es', 'de', 'ko', 'pt']
	)
	for (const meta of LOCALE_LIST) {
		assert.equal(isSupportedLocale(meta.id), true)
		assert.ok(meta.nativeName.length >= 2)
		assert.equal(getLocaleBcp47(meta.id), meta.bcp47)
	}
	assert.equal(getLocaleBcp47('pt'), 'pt-BR')
	assert.equal(getLocaleBcp47('zh-CN'), 'zh-CN')
})

test('normalizeLocale maps BCP-47 variants and falls back cleanly to en', () => {
	assert.equal(normalizeLocale('zh'), 'zh-CN')
	assert.equal(normalizeLocale('zh-Hans'), 'zh-CN')
	assert.equal(normalizeLocale('zh-CN'), 'zh-CN')
	assert.equal(normalizeLocale('zh_SG'), 'zh-CN')
	assert.equal(normalizeLocale('ja-JP'), 'ja')
	assert.equal(normalizeLocale('fr-CA'), 'fr')
	assert.equal(normalizeLocale('it-CH'), 'it')
	assert.equal(normalizeLocale('es-MX'), 'es')
	assert.equal(normalizeLocale('de-AT'), 'de')
	assert.equal(normalizeLocale('ko-KR'), 'ko')
	assert.equal(normalizeLocale('pt-BR'), 'pt')
	assert.equal(normalizeLocale('pt-PT'), 'pt')
	assert.equal(normalizeLocale('nl-NL'), null)
	assert.equal(normalizeLocale(''), null)
	assert.equal(normalizeLocale(undefined), null)
})

test('detectBrowserLocale selects first supported navigator language or falls back to en', () => {
	assert.equal(detectBrowserLocale(['sv-SE', 'ja-JP', 'en-US']), 'ja')
	assert.equal(detectBrowserLocale(['pt-BR', 'en']), 'pt')
	assert.equal(detectBrowserLocale(['zh-Hans-CN']), 'zh-CN')
	assert.equal(detectBrowserLocale(['de-DE']), 'de')
	assert.equal(detectBrowserLocale(['ko-KR']), 'ko')
	assert.equal(detectBrowserLocale(['ar-EG', 'nl-NL']), 'en')
	assert.equal(detectBrowserLocale([]), 'en')
})

test('all 8 non-English locale packs lazy-load cleanly with 100% key, phrase & placeholder parity', async () => {
	const enKeys = Object.keys(en) as I18nKey[]
	assert.ok(enKeys.length >= 850, `Expected >= 850 base keys, got ${enKeys.length}`)
	assert.ok(
		EN_PHRASES.length >= 2500,
		`Expected >= 2500 canonical phrases, got ${EN_PHRASES.length}`
	)

	for (const locale of NON_EN_LOCALES) {
		await ensureLocaleLoaded(locale)
		assert.equal(isLocaleLoaded(locale), true, `Locale ${locale} should be marked loaded`)

		// Verify 100% of en.ts keys exist, are non-empty, and preserve placeholders
		let translatedDiffFromEn = 0
		for (const key of enKeys) {
			const enVal = en[key]
			const locVal = translate(locale, key)
			assert.ok(
				typeof locVal === 'string' && locVal.trim().length > 0,
				`Locale ${locale} missing value for key "${key}"`
			)
			assert.equal(
				extractPlaceholders(locVal),
				extractPlaceholders(enVal),
				`Placeholder mismatch in ${locale} for key "${key}": "${locVal}" vs "${enVal}"`
			)
			if (locVal !== enVal) translatedDiffFromEn++
		}
		assert.ok(
			translatedDiffFromEn / enKeys.length > 0.85,
			`Locale ${locale} has too few translated base keys (${translatedDiffFromEn}/${enKeys.length})`
		)

		// Verify 100% of canonical EN_PHRASES translate cleanly and preserve placeholders
		let phrasesTranslatedDiff = 0
		for (const phrase of EN_PHRASES) {
			const locVal = translatePhrase(locale, phrase)
			assert.ok(
				typeof locVal === 'string' && locVal.trim().length > 0,
				`Locale ${locale} missing phrase "${phrase}"`
			)
			assert.equal(
				extractPlaceholders(locVal),
				extractPlaceholders(phrase),
				`Placeholder mismatch in ${locale} for phrase "${phrase}": "${locVal}"`
			)
			if (locVal !== phrase) phrasesTranslatedDiff++
		}
		assert.ok(
			phrasesTranslatedDiff / EN_PHRASES.length > 0.8,
			`Locale ${locale} has too few translated phrases (${phrasesTranslatedDiff}/${EN_PHRASES.length})`
		)
	}
})

test('translate and translatePhrase interpolate {var} placeholders and reuse en.ts reverse index', async () => {
	await ensureLocaleLoaded('fr')
	await ensureLocaleLoaded('ja')

	const frCancel = translatePhrase('fr', 'Cancel')
	assert.equal(frCancel, translate('fr', 'cancel'))
	assert.notEqual(frCancel, 'Cancel')

	const jaCost = translatePhrase(
		'ja',
		'{action} is estimated at ~{cost} (threshold: {threshold}). Continue?',
		{ action: 'Generate', cost: '$0.03', threshold: '$0.02' }
	)
	assert.ok(jaCost.includes('Generate') && jaCost.includes('$0.03') && jaCost.includes('$0.02'))
	assert.equal(jaCost.includes('{action}'), false)
})

test('matchCommands supports dual-language search in English and active locale', async () => {
	await ensureLocaleLoaded('fr')
	await ensureLocaleLoaded('de')
	await ensureLocaleLoaded('ja')

	const frNative = matchCommands('exporter', PALETTE_COMMANDS, [], 'fr')
	assert.ok(frNative.length > 0, 'French command search should match localized labels')

	const frEnglishFallback = matchCommands('export', PALETTE_COMMANDS, [], 'fr')
	assert.ok(frEnglishFallback.length > 0, 'English fallback search should work in French mode')

	const deNative = matchCommands('ebene', PALETTE_COMMANDS, [], 'de')
	assert.ok(deNative.length > 0, 'German command search should match localized layer commands')

	const jaNative = matchCommands('レイヤー', PALETTE_COMMANDS, [], 'ja')
	assert.ok(jaNative.length > 0, 'Japanese command search should match localized layer commands')
})
