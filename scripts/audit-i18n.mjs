// ImageLab i18n AST Coverage & 9-Locale Dictionary Parity Auditor
// ---------------------------------------------------------------
// Description: Parses every studio TSX file using the TypeScript Compiler API to measure
// exact UI internationalization coverage (target >= 95%), and validates 100% dictionary key
// and phrase completeness + {placeholder} safety across all 9 supported locales
// (en, zh-CN, ja, fr, it, es, de, ko, pt).
//
// Usage:
//   node scripts/audit-i18n.mjs              # Report UI & 9-locale parity metrics
//   node scripts/audit-i18n.mjs --strict     # Exit 1 if UI < 95% or any locale < 100%

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

const ROOT = resolve(import.meta.dirname, '..')
const STUDIO_DIR = join(ROOT, 'src', 'components', 'studio')
const I18N_DIR = join(ROOT, 'src', 'lib', 'i18n')
const TARGET_LOCALES = ['zh-CN', 'ja', 'fr', 'it', 'es', 'de', 'ko', 'pt']

// Technical acronyms, units, keyboard shortcuts, and non-translatable symbols
const NON_TRANSLATABLE_RE =
	/^(?:[\d\s.,:;!?/%×xX+\-–—=()[\]{}<>°#'"·•…|→←↑↓⌘⌥⇧⌫★☆✓✔✕✖●○◉◎◐◰αβγ]+|(?:SVG|PNG|JPG|JPEG|WEBP|AVIF|PDF|PSD|TIFF|TIF|AI|IDML|INDD|DXF|RAW|DNG|CR2|CR3|NEF|ARW|RAF|ORF|RW2|EXR|HDR|RGBA|RGB|CMYK|CMJN|OKLab|OKLCH|LAB|HSL|HSV|HSB|HEX|DPI|PPI|PX|MM|CM|PT|IN|FX|3D|2D|2\.5D|PBR|LUT|ISO|EV|AOV|ZIP|CSV|JSON|TSV|BYOK|URL|API|HTTP|HTTPS|CSS|HTML|GPU|CPU|RAM|VRAM|WebGL2?|WebGPU|ONNX|WASM|CCAPI|WPD|PTP|USB|UTF-8|BOM|ICC|FOGRA39|SWOP|TAC|EXIF|XMP|OCG|NB3|NB2\.1|OpenRouter|Gemini|Photoshop|Illustrator|InDesign|Wacom|ImageLab|Sunmill|Figma|Blender|Krita|GIMP|sRGB|Display P3|Adobe RGB|ACES|AgX|Reinhard|G-Pen|ABR|ILBR|ILB|ILFX|W|H|X|Y|Z|R|G|B|A|L|C|M|K|S|V|N|E|I|O|P|T|U|F|J|D|G|Ctrl\+[A-Z0-9+/\- ]+|Cmd\+[A-Z0-9+/\- ]+|Alt\+[A-Z0-9+/\- ]+|Shift\+[A-Z0-9+/\- ]+|⌘[A-Z0-9⌥⇧]+|[0-9]+(?:\.[0-9]+)?(?:px|pt|mm|cm|in|%|×|x|K|MB|KB|GB|ms|fps|deg|°|ev|EV|DPI|Hz)?))$/i

const UI_ATTR_NAMES = new Set(['title', 'placeholder', 'aria-label', 'alt'])

export function isTranslatableUiText(raw) {
	if (typeof raw !== 'string') return false
	const s = raw.replace(/\s+/g, ' ').trim()
	if (s.length < 2) return false
	if (!/[A-Za-z]{2,}/.test(s)) return false
	if (NON_TRANSLATABLE_RE.test(s)) return false
	if (/^(?:https?:\/\/|\/|\.\/|\.\.\/|#[0-9a-f]{3,8}$|data:|var\(--)/i.test(s)) return false
	if (/^[a-z0-9_-]+\.(?:png|jpg|jpeg|webp|svg|pdf|psd|ilb|json|css|tsx?|rs)$/i.test(s)) return false
	if (!/\s/.test(s) && (/_/.test(s) || /^[a-z]+[A-Z][a-zA-Z0-9]*$/.test(s))) return false
	if (/^(?:flex|grid|bg-|text-|border-|px-|py-|gap-|rounded|items-|justify-)/.test(s)) return false
	if (
		/^[a-z]{2,4}$/.test(s) &&
		!/^(?:add|all|new|off|yes|no|top|end|low|raw|fit|cut|set|run|key|fog|hue|sat|lum|min|max|sum|bar|pie|arc|dot|pen|oil|wet|dry|mix|gap|row|col|red|ice|sun|sky|tag|use|any|one|two|out|box|map|log|pad)$/i.test(
			s
		)
	)
		return false
	return true
}

function walkFiles(dir, exts, acc = []) {
	if (!existsSync(dir)) return acc
	for (const ent of readdirSync(dir, { withFileTypes: true })) {
		const full = join(dir, ent.name)
		if (ent.isDirectory()) {
			if (ent.name === '__tests__' || ent.name === 'node_modules') continue
			walkFiles(full, exts, acc)
		} else if (exts.some((e) => ent.name.endsWith(e))) {
			acc.push(full)
		}
	}
	return acc
}

function isInsideI18nCall(node) {
	let cur = node.parent
	while (cur) {
		if (ts.isCallExpression(cur)) {
			const expr = cur.expression
			const name = ts.isIdentifier(expr)
				? expr.text
				: ts.isPropertyAccessExpression(expr)
					? expr.name.text
					: ''
			if (
				name === 't' ||
				name === 'tr' ||
				name === 'translate' ||
				name === 'translatePhrase' ||
				name === 'formatShortcut'
			) {
				return true
			}
		}
		cur = cur.parent
	}
	return false
}

export function auditStudioComponents() {
	const tsxFiles = walkFiles(STUDIO_DIR, ['.tsx'])
	let localizedNodes = 0
	let hardcodedNodes = 0
	const hardcodedByFile = []
	const trPhrases = new Set()

	for (const filePath of tsxFiles) {
		const src = readFileSync(filePath, 'utf8')
		const sf = ts.createSourceFile(filePath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
		let fileLoc = 0
		let fileHard = 0
		const fileSamples = []

		function visit(node) {
			if (ts.isCallExpression(node)) {
				const expr = node.expression
				const name = ts.isIdentifier(expr) ? expr.text : ''
				if (name === 't' || name === 'tr' || name === 'translate' || name === 'translatePhrase') {
					fileLoc++
					if (name === 'tr' && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
						trPhrases.add(node.arguments[0].text)
					}
					if (
						name === 'translatePhrase' &&
						node.arguments[1] &&
						ts.isStringLiteralLike(node.arguments[1])
					) {
						trPhrases.add(node.arguments[1].text)
					}
				}
			}

			if (ts.isJsxText(node)) {
				const text = node.getText(sf).replace(/\s+/g, ' ').trim()
				if (isTranslatableUiText(text)) {
					fileHard++
					if (fileSamples.length < 6) fileSamples.push(text)
				}
			}

			if (
				ts.isJsxAttribute(node) &&
				ts.isIdentifier(node.name) &&
				UI_ATTR_NAMES.has(node.name.text)
			) {
				const init = node.initializer
				if (init && ts.isStringLiteral(init)) {
					if (isTranslatableUiText(init.text)) {
						fileHard++
						if (fileSamples.length < 6) fileSamples.push(`${node.name.text}="${init.text}"`)
					}
				} else if (init && ts.isJsxExpression(init) && init.expression) {
					checkExprForHardcodedStrings(init.expression)
				}
			}

			if (
				ts.isJsxExpression(node) &&
				node.expression &&
				node.parent &&
				(ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
			) {
				checkExprForHardcodedStrings(node.expression)
			}

			ts.forEachChild(node, visit)
		}

		function checkExprForHardcodedStrings(expr) {
			if (!expr || isInsideI18nCall(expr)) return
			if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
				if (isTranslatableUiText(expr.text)) {
					fileHard++
					if (fileSamples.length < 6) fileSamples.push(`'${expr.text}'`)
				}
				return
			}
			if (ts.isConditionalExpression(expr)) {
				checkExprForHardcodedStrings(expr.whenTrue)
				checkExprForHardcodedStrings(expr.whenFalse)
				return
			}
			if (ts.isBinaryExpression(expr)) {
				const op = expr.operatorToken.kind
				if (
					op === ts.SyntaxKind.BarBarToken ||
					op === ts.SyntaxKind.QuestionQuestionToken ||
					op === ts.SyntaxKind.AmpersandAmpersandToken
				) {
					checkExprForHardcodedStrings(expr.right)
				}
			}
		}

		visit(sf)
		localizedNodes += fileLoc
		hardcodedNodes += fileHard
		if (fileHard > 0) {
			hardcodedByFile.push({
				file: relative(STUDIO_DIR, filePath).replace(/\\/g, '/'),
				localized: fileLoc,
				hardcoded: fileHard,
				samples: fileSamples
			})
		}
	}

	hardcodedByFile.sort((a, b) => b.hardcoded - a.hardcoded)
	const totalUi = localizedNodes + hardcodedNodes
	const uiCoveragePct = totalUi > 0 ? Number(((localizedNodes / totalUi) * 100).toFixed(2)) : 100

	return {
		filesScanned: tsxFiles.length,
		localizedNodes,
		hardcodedNodes,
		uiCoveragePct,
		trPhrasesCount: trPhrases.size,
		trPhrases: [...trPhrases].sort(),
		hardcodedByFile
	}
}

function parseObjectExport(filePath) {
	if (!existsSync(filePath)) return null
	const sf = ts.createSourceFile(
		filePath,
		readFileSync(filePath, 'utf8'),
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TS
	)
	const map = {}
	function visit(node) {
		if (ts.isVariableDeclaration(node) && node.initializer) {
			let expr = node.initializer
			if (ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr)) expr = expr.expression
			if (ts.isObjectLiteralExpression(expr)) {
				for (const prop of expr.properties) {
					if (ts.isPropertyAssignment(prop)) {
						const key =
							ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : null
						if (key !== null && ts.isStringLiteralLike(prop.initializer)) {
							map[key] = prop.initializer.text
						}
					}
				}
			}
		}
		ts.forEachChild(node, visit)
	}
	visit(sf)
	return map
}

function parseArrayExport(filePath) {
	if (!existsSync(filePath)) return null
	const sf = ts.createSourceFile(
		filePath,
		readFileSync(filePath, 'utf8'),
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TS
	)
	const items = []
	function visit(node) {
		if (ts.isVariableDeclaration(node) && node.initializer) {
			let expr = node.initializer
			if (ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr)) expr = expr.expression
			if (ts.isArrayLiteralExpression(expr)) {
				for (const el of expr.elements) {
					if (ts.isStringLiteralLike(el)) items.push(el.text)
				}
			}
		}
		ts.forEachChild(node, visit)
	}
	visit(sf)
	return items
}

function extractPlaceholders(str) {
	const m = str.match(/\{[a-zA-Z0-9_]+\}/g)
	return m ? [...new Set(m)].sort().join(',') : ''
}

export function auditLocaleDictionaries() {
	const enDict = parseObjectExport(join(I18N_DIR, 'en.ts')) ?? {}
	const enKeys = Object.keys(enDict)
	const enPhrases = parseArrayExport(join(I18N_DIR, 'phrases', 'en.ts')) ?? []

	const locales = {}
	let allPass = true

	for (const loc of TARGET_LOCALES) {
		const dictPath = loc === 'fr' ? join(I18N_DIR, 'fr.ts') : join(I18N_DIR, 'keys', `${loc}.ts`)
		const phrasesPath = join(I18N_DIR, 'phrases', `${loc}.ts`)
		const dict = parseObjectExport(dictPath)
		const phrases = parseObjectExport(phrasesPath)

		let keysTranslated = 0
		let keyPlaceholderMismatches = 0
		const missingKeys = []
		if (dict) {
			for (const k of enKeys) {
				const v = dict[k]
				if (typeof v === 'string' && v.trim().length > 0) {
					keysTranslated++
					if (extractPlaceholders(enDict[k]) !== extractPlaceholders(v)) {
						keyPlaceholderMismatches++
					}
				} else {
					missingKeys.push(k)
				}
			}
		}

		let phrasesTranslated = 0
		let phrasePlaceholderMismatches = 0
		const missingPhrases = []
		if (phrases) {
			for (const p of enPhrases) {
				const v = phrases[p]
				if (typeof v === 'string' && v.trim().length > 0) {
					phrasesTranslated++
					if (extractPlaceholders(p) !== extractPlaceholders(v)) {
						phrasePlaceholderMismatches++
					}
				} else {
					missingPhrases.push(p)
				}
			}
		}

		const keysPct =
			enKeys.length > 0 ? Number(((keysTranslated / enKeys.length) * 100).toFixed(2)) : 100
		const phrasesPct =
			enPhrases.length > 0 ? Number(((phrasesTranslated / enPhrases.length) * 100).toFixed(2)) : 100

		const locOk =
			Boolean(dict) &&
			Boolean(phrases) &&
			keysTranslated === enKeys.length &&
			phrasesTranslated === enPhrases.length &&
			keyPlaceholderMismatches === 0 &&
			phrasePlaceholderMismatches === 0

		if (!locOk) allPass = false

		locales[loc] = {
			keys: `${keysTranslated}/${enKeys.length} (${keysPct}%)`,
			phrases: `${phrasesTranslated}/${enPhrases.length} (${phrasesPct}%)`,
			placeholderMismatches: keyPlaceholderMismatches + phrasePlaceholderMismatches,
			missingKeysSample: missingKeys.slice(0, 5),
			missingPhrasesSample: missingPhrases.slice(0, 5),
			ok: locOk
		}
	}

	return {
		enKeysCount: enKeys.length,
		enPhrasesCount: enPhrases.length,
		allPass,
		locales
	}
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url
if (isMain) {
	const strict = process.argv.includes('--strict')
	const uiReport = auditStudioComponents()
	const dictReport = auditLocaleDictionaries()

	console.log('=== ImageLab 9-Locale i18n AST & Parity Audit ===')
	console.log(
		JSON.stringify(
			{
				ui: {
					filesScanned: uiReport.filesScanned,
					localizedNodes: uiReport.localizedNodes,
					hardcodedNodes: uiReport.hardcodedNodes,
					uiCoveragePct: uiReport.uiCoveragePct,
					trPhrasesCount: uiReport.trPhrasesCount
				},
				dictionaries: dictReport
			},
			null,
			2
		)
	)

	if (strict) {
		let failed = false
		if (uiReport.uiCoveragePct < 95) {
			console.error(
				`\n✖ UI i18n coverage ${uiReport.uiCoveragePct}% is below required 95% threshold.`
			)
			failed = true
		}
		if (!dictReport.allPass) {
			console.error('\n✖ One or more target locales have missing keys, phrases, or placeholders.')
			failed = true
		}
		if (failed) process.exit(1)
		console.log(
			`\n✓ STRICT i18n PASS: ${uiReport.uiCoveragePct}% UI coverage · 9/9 locales at 100% key & phrase parity (${dictReport.enKeysCount} keys + ${dictReport.enPhrasesCount} phrases).`
		)
	}
}
