// ImageLab Recette QA — Deterministic Validator & Live Codebase Coverage Auditor (Schema 2.0.0)
// ----------------------------------------------------------------------------------------------
// Validates strict 4-level hierarchy (PG -> SM -> TL -> FT), unique canonical IDs, 100% RTM
// traceability (REQ <-> TC), Gherkin acceptance criteria (AC), sequential 1..N steps, real
// sourceFiles/automatedTests paths, plain-French tester readability, and 100% live coverage of
// ImageLab's 6 live registries (tools, blends, filters, brushes, rawFormats, dialogs).

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
export const SKILL_ROOT = resolve(__dirname, '..')
export const REPO_ROOT = resolve(SKILL_ROOT, '..', '..', '..')
export const DATA_DIR = join(SKILL_ROOT, 'data')
export const PAGES_DIR = join(DATA_DIR, 'pages')

const VALID_PLANES = new Set([
	'shell',
	'compose',
	'vector',
	'generate',
	'shoot',
	'editorial',
	'transverse'
])
const VALID_TOOL_KINDS = new Set([
	'ui-component',
	'panel',
	'modal',
	'canvas',
	'engine',
	'tool',
	'shortcut',
	'io',
	'desktop',
	'workflow'
])
const VALID_PRIORITIES = new Set(['P0', 'P1', 'P2', 'P3'])
const VALID_TYPES = new Set([
	'nominal',
	'visual',
	'edge',
	'error',
	'security',
	'ux-a11y',
	'performance',
	'persistence',
	'undo-redo',
	'interop',
	'regression',
	'e2e'
])
const VALID_COSTS = new Set(['free', 'byok'])
const VALID_AUTOMATION = new Set(['manual', 'automated-unit', 'automated-e2e', 'semi-auto'])
const VALID_AUDIENCES = new Set(['testeur-qa', 'tech-qa', 'dev-auto'])
const VALID_BIZ = new Set(['critique', 'elevee', 'moyenne', 'faible'])
const VALID_REQ_CATEGORIES = new Set([
	'fonctionnel',
	'rendu-visuel',
	'ergonomie',
	'ux-erreur',
	'interop-formats',
	'performance-gpu',
	'securite-locale',
	'ia-creative'
])
const VALID_DELIVERY = new Set(['livre', 'partiel', 'cible-roadmap'])

const ID_PATTERNS = {
	page: /^PG-\d{2,}$/,
	submodule: /^SM-\d{2,}\.\d{2,}$/,
	tool: /^TL-\d{2,}\.\d{2,}\.\d{2,}$/,
	feature: /^FT-\d{2,}\.\d{2,}\.\d{2,}\.\d{2,}$/,
	req: /^REQ-[A-Z0-9._-]+$/,
	ac: /^AC-[A-Z0-9._-]+$/,
	tc: /^TC-[A-Z0-9._-]+$/
}

const WORKSPACE_PERSONA_RE =
	/\b(?:la\s+persona|les\s+personas|persona\s+(?:Composer|Compose|Vecteur|Vector|Générer|Generate|Shoot))\b/i
const CODE_FILE_IN_PROSE_RE = /\b[\w-]+\.(?:tsx?|jsx?|mjs|rs|css)\b/i
const DEV_IDENTIFIER_RE =
	/\b(?:AppBar|ActionBar|ToolRail|ToolOptionsBar|LayersPanel|HistoryPanel|BrushesPanel|ColorPanel|ScopesPanel|ShootSessionPanel|ShootLibraryBar|TetherDeckPanel|TetherLiveViewStage|SpriteWorldInspector|HeroAnchorsStage|AssetCatalogStage|SpritePackGridView|SpriteInspectorView|CloverpatchWorldStage|SpriteStyleBibleView|BatchGridStage|RefsBrandTab|RawDevelopControls|AiStudioTab|DarkroomGradingPanel|ProceduralTimelineBar|DepthSliceGizmo|StudioErrorBoundary|ExportDialog|SettingsDialog|ShortcutsDialog|AboutDialog|NewDocDialog|ConfirmDialog|ConvertLayerDialog|FilterGalleryDialog|BrushStudioDialog|PatternDialog|ProceduralStudioDialog|CropResizeDialog|ShootStageMode|TetherCameraSettings|maskComposite|perceptionAlign|rawFormats|spriteAutotile|spriteRecolor|spriteWorldQa|spriteWorldPipeline|containerWorker|compositorCanvas2d|encodePng16|encodeTiff16Rgb|detectAvifEncodeSupport|triggerAf|cleanBetweenStrokes|applyPerTip|invertForTransparency|taperMinSize|ridgeSharpness|vectorBrushStrokes|isAiGuide|followStroke|smudgeOnly|wetEdges|monoFilterHue|commitLayerSource|continueTurn|window\.__xss|closedby|focusgroup|rAF|hC<=)\b/
const ENGINE_JARGON_RE =
	/\b(?:WebGL2?|GLSL|FBO|RGBA16F|float16|premultiplied|requestAnimationFrame|IndexedDB|localStorage|sessionStorage|HMR|DOM|XSS|pointerdown|pointerup|Cook-Torrance|GGX|Fritsch-Carlson|Casteljau|Kubelka-Munk|Sobel|CIELAB|ONNX|VRAM|NaN|IHDR|IRE|LUT|DnD|BYOK|coalesc\w*|hot-unplug|round-trip|auto-sync|nearest-neighbor|Y-sort\w*|dirty|fallback|flicker|banding|overshoot|FOUC|WCAG|IPC|CLI|SSDP|WPD|PTP|EVF|SSAO|Raymarch\w*|buildup|Canvas2D|PBR|AOV|GPU|CPU|UTF-8|HTTP|React|Tauri|DevTools|console\.log|GC)\b/i
const RAW_HTML_TAG_RE = /<(?:dialog|script|img|foreignObject|a)\b/i

function readRepoText(rel) {
	return readFileSync(join(REPO_ROOT, rel), 'utf8')
}

export function collectLiveRegistries() {
	const toolsSrc = readRepoText('src/lib/toolRegistry.ts')
	const toolsMatch = toolsSrc.match(/ALL_TOOL_IDS[^=]*=\s*\[([\s\S]*?)\]/)?.[1] ?? ''
	const tools = [...toolsMatch.matchAll(/'([^']+)'/g)].map((m) => m[1])

	const blendSrc = readRepoText('src/lib/blendModes.ts')
	const blends = [...blendSrc.matchAll(/^\s+id:\s*'([^']+)'/gm)].map((m) => m[1])

	const fltSrc = readRepoText('src/lib/filterCatalog.ts')
	const fltLines = fltSrc.split(/\r?\n/)
	const filters = []
	for (let i = 0; i < fltLines.length; i++) {
		const m = fltLines[i].match(/^\t\t?id:\s*'([^']+)'/)
		if (!m) continue
		const chunk = fltLines.slice(i, i + 10).join('\n')
		if (/category:\s*'[^']+'/.test(chunk)) filters.push(m[1])
	}

	const brushSrc = readRepoText('src/lib/brush/defaultBrushes.ts')
	const brushes = [
		...brushSrc.matchAll(/id:\s*'([^']+)',\s*\n\s*name:\s*'[^']+',\s*\n\s*folder:\s*'[^']+'/g)
	].map((m) => m[1])

	const rawSrc = readRepoText('src/lib/raw/rawFormats.ts')
	const rawMatch = rawSrc.match(/RAW_EXTENSIONS\s*=\s*\[([\s\S]*?)\]/)?.[1] ?? ''
	const rawFormats = [...rawMatch.matchAll(/'([^']+)'/g)].map((m) => m[1])

	const studioDir = join(REPO_ROOT, 'src', 'components', 'studio')
	const dialogs = []
	function walkDialogs(dir) {
		for (const ent of readdirSync(dir, { withFileTypes: true })) {
			const full = join(dir, ent.name)
			if (ent.isDirectory()) walkDialogs(full)
			else if (ent.name.endsWith('Dialog.tsx')) dialogs.push(ent.name)
		}
	}
	walkDialogs(studioDir)
	dialogs.sort()

	return { tools, blends, filters, brushes, rawFormats, dialogs }
}

export function loadModularCatalog(dataDir = DATA_DIR) {
	const metaPath = join(dataDir, 'meta.json')
	const pagesDir = join(dataDir, 'pages')
	if (!existsSync(metaPath)) {
		throw new Error(`Missing ${metaPath}`)
	}
	const metaDoc = JSON.parse(readFileSync(metaPath, 'utf8'))
	const pages = []
	if (existsSync(pagesDir)) {
		for (const file of readdirSync(pagesDir).sort()) {
			if (!file.endsWith('.json')) continue
			const pageObj = JSON.parse(readFileSync(join(pagesDir, file), 'utf8'))
			if (Array.isArray(pageObj)) pages.push(...pageObj)
			else pages.push(pageObj)
		}
	}
	return {
		schemaVersion: metaDoc.schemaVersion || '2.0.0',
		meta: metaDoc.meta || metaDoc,
		pages
	}
}

export function validateCatalog(catalog, opts = {}) {
	const checkCodebase = opts.checkCodebase !== false
	const checkReadability = opts.checkReadability !== false
	const errors = []
	const warnings = []
	const seenIds = new Map()

	const covered = {
		tools: new Set(),
		blends: new Set(),
		filters: new Set(),
		brushes: new Set(),
		dialogs: new Set(),
		rawFormats: new Set()
	}
	const coveredOwners = {
		tools: new Map(),
		blends: new Map(),
		filters: new Map(),
		brushes: new Map(),
		dialogs: new Map(),
		rawFormats: new Map()
	}

	function registerId(kind, id, ctx) {
		if (!id || typeof id !== 'string') {
			errors.push(`[${ctx}] Missing ${kind} id`)
			return
		}
		if (!ID_PATTERNS[kind].test(id)) {
			errors.push(`[${ctx}] Invalid ${kind} id format: "${id}"`)
		}
		if (seenIds.has(id)) {
			errors.push(`[${ctx}] Duplicate id "${id}" (already at ${seenIds.get(id)})`)
		} else {
			seenIds.set(id, ctx)
		}
	}

	function checkTesterReadable(text, ctx) {
		if (!checkReadability || typeof text !== 'string' || !text) return
		if (WORKSPACE_PERSONA_RE.test(text)) {
			errors.push(`${ctx}: ambiguous workspace wording ("persona") — use "espace de travail"`)
		}
		const fileMatch = text.match(CODE_FILE_IN_PROSE_RE)
		if (fileMatch) {
			errors.push(
				`${ctx}: code filename "${fileMatch[0]}" in tester prose — keep paths in sourceFiles/technicalNotes`
			)
		}
		const idMatch = text.match(DEV_IDENTIFIER_RE)
		if (idMatch) {
			errors.push(
				`${ctx}: internal identifier "${idMatch[0]}" in tester prose — describe visible UI in plain French`
			)
		}
		const jargonMatch = text.match(ENGINE_JARGON_RE)
		if (jargonMatch) {
			errors.push(
				`${ctx}: engine/dev jargon "${jargonMatch[0]}" in tester prose — rephrase in plain tester French`
			)
		}
		const tagMatch = text.match(RAW_HTML_TAG_RE)
		if (tagMatch) {
			errors.push(`${ctx}: raw HTML tag "${tagMatch[0]}" in tester prose`)
		}
	}

	if (catalog.schemaVersion !== '2.0.0') {
		errors.push(`Unsupported schemaVersion: "${catalog.schemaVersion}" (expected "2.0.0")`)
	}
	const meta = catalog.meta
	if (!meta || typeof meta !== 'object') {
		errors.push('Missing top-level meta object')
	} else {
		for (const k of [
			'project',
			'version',
			'campaign',
			'environments',
			'personas',
			'releaseGates'
		]) {
			if (!meta[k]) errors.push(`[meta] Missing required field "${k}"`)
		}
	}

	const pages = Array.isArray(catalog.pages) ? catalog.pages : []
	if (pages.length === 0) errors.push('Top-level pages must be a non-empty array')

	const stats = {
		pages: 0,
		submodules: 0,
		tools: 0,
		features: 0,
		requirements: 0,
		acceptanceCriteria: 0,
		tests: 0,
		steps: 0,
		byPriority: { P0: 0, P1: 0, P2: 0, P3: 0 },
		byCost: { free: 0, byok: 0 },
		byType: {},
		byAutomation: {},
		byAudience: {},
		byBusinessValue: {},
		byCategory: {},
		byDeliveryStatus: {}
	}
	const pageSummaries = []

	for (let pi = 0; pi < pages.length; pi++) {
		const page = pages[pi]
		const pId = page.id || `pages[${pi}]`
		registerId('page', page.id, `pages[${pi}]`)
		stats.pages++
		if (!VALID_PLANES.has(page.plane)) errors.push(`[${pId}] Invalid plane: "${page.plane}"`)
		checkTesterReadable(page.title, `${pId}.title`)
		checkTesterReadable(page.description, `${pId}.description`)

		const sms = Array.isArray(page.submodules) ? page.submodules : []
		if (sms.length === 0) errors.push(`[${pId}] Must contain >= 1 submodule`)

		let pSm = 0,
			pTl = 0,
			pFt = 0,
			pReq = 0,
			pTc = 0

		for (let si = 0; si < sms.length; si++) {
			const sm = sms[si]
			const smId = sm.id || `${pId}.sm[${si}]`
			registerId('submodule', sm.id, `${pId}.submodules[${si}]`)
			stats.submodules++
			pSm++
			checkTesterReadable(sm.title, `${smId}.title`)
			checkTesterReadable(sm.description, `${smId}.description`)

			const tls = Array.isArray(sm.tools) ? sm.tools : []
			if (tls.length === 0) errors.push(`[${smId}] Must contain >= 1 tool`)

			for (let ti = 0; ti < tls.length; ti++) {
				const tl = tls[ti]
				const tlId = tl.id || `${smId}.tl[${ti}]`
				registerId('tool', tl.id, `${smId}.tools[${ti}]`)
				stats.tools++
				pTl++
				if (!VALID_TOOL_KINDS.has(tl.kind)) errors.push(`[${tlId}] Invalid tool kind: "${tl.kind}"`)
				checkTesterReadable(tl.title, `${tlId}.title`)
				checkTesterReadable(tl.description, `${tlId}.description`)

				const fts = Array.isArray(tl.features) ? tl.features : []
				if (fts.length === 0) errors.push(`[${tlId}] Must contain >= 1 feature`)

				for (let fi = 0; fi < fts.length; fi++) {
					const ft = fts[fi]
					const ftId = ft.id || `${tlId}.ft[${fi}]`
					registerId('feature', ft.id, `${tlId}.features[${fi}]`)
					stats.features++
					pFt++
					if (!VALID_PRIORITIES.has(ft.criticality)) {
						errors.push(`[${ftId}] Invalid criticality: "${ft.criticality}"`)
					}
					checkTesterReadable(ft.title, `${ftId}.title`)
					checkTesterReadable(ft.summary, `${ftId}.summary`)
					for (const br of ft.businessRules || []) checkTesterReadable(br, `${ftId}.businessRules`)

					if (!Array.isArray(ft.sourceFiles) || ft.sourceFiles.length === 0) {
						errors.push(`[${ftId}] Missing sourceFiles`)
					} else if (checkCodebase) {
						for (const sf of ft.sourceFiles) {
							if (!existsSync(join(REPO_ROOT, sf))) {
								errors.push(`[${ftId}] sourceFile not found: "${sf}"`)
							}
						}
					}
					if (checkCodebase && Array.isArray(ft.automatedTests)) {
						for (const tf of ft.automatedTests) {
							if (!existsSync(join(REPO_ROOT, tf))) {
								errors.push(`[${ftId}] automatedTest file not found: "${tf}"`)
							}
						}
					}
					if (ft.coverageRefs) {
						for (const key of Object.keys(covered)) {
							const arr = ft.coverageRefs[key]
							if (!Array.isArray(arr)) continue
							if (arr.length > 1) {
								errors.push(
									`[${ftId}] coverageRefs.${key} aggregates ${arr.length} items (${arr.join(', ')}) — max 1 per feature`
								)
							}
							for (const item of arr) {
								if (coveredOwners[key].has(item)) {
									errors.push(
										`[${ftId}] duplicate coverageRefs.${key} "${item}" (owned by ${coveredOwners[key].get(item)})`
									)
								} else {
									coveredOwners[key].set(item, ftId)
								}
								covered[key].add(item)
							}
						}
					}

					const reqIdsInFeat = new Set()
					const coveredReqsInFeat = new Set()

					const needs = Array.isArray(ft.userNeeds) ? ft.userNeeds : []
					if (needs.length === 0) errors.push(`[${ftId}] Must define >= 1 userNeed (REQ-*)`)
					for (let ri = 0; ri < needs.length; ri++) {
						const need = needs[ri]
						const rId = need.id || `${ftId}.req[${ri}]`
						registerId('req', need.id, `${ftId}.userNeeds[${ri}]`)
						reqIdsInFeat.add(need.id)
						stats.requirements++
						pReq++

						if (!VALID_BIZ.has(need.businessValue)) {
							errors.push(`[${rId}] Invalid businessValue: "${need.businessValue}"`)
						} else {
							stats.byBusinessValue[need.businessValue] =
								(stats.byBusinessValue[need.businessValue] || 0) + 1
						}
						if (need.category) {
							if (!VALID_REQ_CATEGORIES.has(need.category)) {
								errors.push(`[${rId}] Invalid category: "${need.category}"`)
							} else {
								stats.byCategory[need.category] = (stats.byCategory[need.category] || 0) + 1
							}
						}
						if (need.deliveryStatus) {
							if (!VALID_DELIVERY.has(need.deliveryStatus)) {
								errors.push(`[${rId}] Invalid deliveryStatus: "${need.deliveryStatus}"`)
							} else {
								stats.byDeliveryStatus[need.deliveryStatus] =
									(stats.byDeliveryStatus[need.deliveryStatus] || 0) + 1
							}
						}
						for (const fld of ['asA', 'iWant', 'soThat']) {
							if (typeof need[fld] !== 'string' || need[fld].trim().length < 2) {
								errors.push(`[${rId}] Missing/short "${fld}"`)
							} else {
								checkTesterReadable(need[fld], `${rId}.${fld}`)
							}
						}
					}

					const acs = Array.isArray(ft.acceptanceCriteria) ? ft.acceptanceCriteria : []
					if (acs.length === 0) errors.push(`[${ftId}] Must define >= 1 acceptanceCriterion (AC-*)`)
					for (let ai = 0; ai < acs.length; ai++) {
						const ac = acs[ai]
						const acId = ac.id || `${ftId}.ac[${ai}]`
						registerId('ac', ac.id, `${ftId}.acceptanceCriteria[${ai}]`)
						stats.acceptanceCriteria++
						for (const fld of ['given', 'when', 'then']) {
							if (typeof ac[fld] !== 'string' || ac[fld].trim().length < 4) {
								errors.push(`[${acId}] Missing/short "${fld}"`)
							} else {
								checkTesterReadable(ac[fld], `${acId}.${fld}`)
							}
						}
					}

					const tests = Array.isArray(ft.tests) ? ft.tests : []
					if (tests.length === 0) errors.push(`[${ftId}] Must define >= 1 test case (TC-*)`)
					for (let tci = 0; tci < tests.length; tci++) {
						const tc = tests[tci]
						const tcId = tc.id || `${ftId}.tc[${tci}]`
						registerId('tc', tc.id, `${ftId}.tests[${tci}]`)
						stats.tests++
						pTc++

						if (!VALID_PRIORITIES.has(tc.priority)) errors.push(`[${tcId}] Invalid priority`)
						else stats.byPriority[tc.priority]++

						if (!VALID_TYPES.has(tc.type)) errors.push(`[${tcId}] Invalid type "${tc.type}"`)
						else stats.byType[tc.type] = (stats.byType[tc.type] || 0) + 1

						const cost = tc.cost || 'free'
						if (!VALID_COSTS.has(cost)) errors.push(`[${tcId}] Invalid cost "${cost}"`)
						else stats.byCost[cost]++

						if (!VALID_AUTOMATION.has(tc.automationStatus)) {
							errors.push(`[${tcId}] Invalid automationStatus "${tc.automationStatus}"`)
						} else {
							stats.byAutomation[tc.automationStatus] =
								(stats.byAutomation[tc.automationStatus] || 0) + 1
						}

						const aud = tc.audience || 'testeur-qa'
						if (!VALID_AUDIENCES.has(aud)) errors.push(`[${tcId}] Invalid audience "${aud}"`)
						else stats.byAudience[aud] = (stats.byAudience[aud] || 0) + 1

						const isTesterReadable = aud === 'testeur-qa'
						if (isTesterReadable) {
							checkTesterReadable(tc.title, `${tcId}.title`)
							checkTesterReadable(tc.expectedResult, `${tcId}.expectedResult`)
							for (const pre of tc.preconditions || []) {
								checkTesterReadable(pre, `${tcId}.preconditions`)
							}
							for (const td of tc.testData || []) {
								checkTesterReadable(td, `${tcId}.testData`)
							}
						}

						if (!Array.isArray(tc.requirementIds) || tc.requirementIds.length === 0) {
							errors.push(`[${tcId}] Must link >= 1 requirementId`)
						} else {
							for (const rr of tc.requirementIds) {
								if (!reqIdsInFeat.has(rr)) {
									errors.push(`[${tcId}] Unknown requirementId "${rr}" (not in ${ftId})`)
								} else {
									coveredReqsInFeat.add(rr)
								}
							}
						}

						if (!Array.isArray(tc.steps) || tc.steps.length === 0) {
							errors.push(`[${tcId}] Must contain >= 1 step`)
						} else {
							stats.steps += tc.steps.length
							tc.steps.forEach((st, idx) => {
								if (st.step !== idx + 1) {
									errors.push(`[${tcId}] Step ${idx + 1} has mismatched step number ${st.step}`)
								}
								if (!st.action || st.action.trim().length < 4) {
									errors.push(`[${tcId}] Step ${idx + 1} missing action`)
								} else if (isTesterReadable) {
									checkTesterReadable(st.action, `${tcId}.step${idx + 1}.action`)
								}
								if (!st.expected || st.expected.trim().length < 4) {
									errors.push(`[${tcId}] Step ${idx + 1} missing expected`)
								} else if (isTesterReadable) {
									checkTesterReadable(st.expected, `${tcId}.step${idx + 1}.expected`)
								}
							})
						}

						if (!tc.expectedResult || tc.expectedResult.trim().length < 6) {
							errors.push(`[${tcId}] Missing expectedResult`)
						}
						if (checkCodebase && tc.automatedRef) {
							const refFile = tc.automatedRef.split(/\s*->\s*|#/)[0].trim()
							if (!existsSync(join(REPO_ROOT, refFile))) {
								errors.push(`[${tcId}] automatedRef file not found: "${refFile}"`)
							}
						}
					}

					for (const rid of reqIdsInFeat) {
						if (!coveredReqsInFeat.has(rid)) {
							errors.push(`[${ftId}] Uncovered REQ in RTM: "${rid}"`)
						}
					}
				}
			}
		}

		pageSummaries.push({
			id: pId,
			code: page.code || '',
			title: page.title || '',
			plane: page.plane || '',
			submodules: pSm,
			tools: pTl,
			features: pFt,
			requirements: pReq,
			tests: pTc
		})
	}

	const coverageSummary = {}
	if (checkCodebase) {
		const live = collectLiveRegistries()
		for (const [key, liveList] of Object.entries(live)) {
			const liveSet = new Set(liveList)
			const missing = liveList.filter((item) => !covered[key].has(item))
			const stale = [...covered[key]].filter((item) => !liveSet.has(item))
			coverageSummary[key] = {
				total: liveList.length,
				covered: liveList.length - missing.length,
				missing,
				stale
			}
			if (missing.length > 0) {
				errors.push(`Unmapped codebase ${key} (${missing.length}): ${missing.join(', ')}`)
			}
			if (stale.length > 0) {
				warnings.push(`Stale coverageRefs.${key} not in live code: ${stale.join(', ')}`)
			}
		}
	}

	return {
		valid: errors.length === 0,
		errors,
		warnings,
		stats,
		coverageSummary,
		pages: pageSummaries
	}
}

// CLI execution
const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url
if (isMain) {
	const args = process.argv.slice(2)
	const fileFlagIdx = args.indexOf('--file')
	const asJson = args.includes('--json')
	let catalog
	try {
		if (fileFlagIdx >= 0 && args[fileFlagIdx + 1]) {
			catalog = JSON.parse(readFileSync(resolve(args[fileFlagIdx + 1]), 'utf8'))
		} else {
			catalog = loadModularCatalog(DATA_DIR)
		}
	} catch (err) {
		console.error('ERROR loading catalog:', err.message)
		process.exit(2)
	}

	const report = validateCatalog(catalog, { checkCodebase: true, checkReadability: true })
	if (asJson) {
		console.log(JSON.stringify(report, null, 2))
	} else {
		console.log('=== ImageLab Recette QA Audit (Schema 2.0.0) ===')
		console.log(
			JSON.stringify(
				{
					stats: report.stats,
					coverageSummary: report.coverageSummary,
					warnings: report.warnings,
					errorCount: report.errors.length
				},
				null,
				2
			)
		)
	}
	if (!report.valid) {
		console.error(`\nVALIDATION ERRORS (${report.errors.length}):`)
		for (const e of report.errors.slice(0, 40)) console.error(`  ✖ ${e}`)
		if (report.errors.length > 40) console.error(`  ... (+${report.errors.length - 40} more)`)
		process.exit(1)
	}
	if (!asJson) {
		console.log(
			'\n✔ Recette QA schema 2.0.0, 100% RTM (REQ <-> TC), Gherkin AC, readability & 6-registry live codebase coverage PASSED.'
		)
	}
}
