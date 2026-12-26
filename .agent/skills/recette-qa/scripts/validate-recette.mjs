// ImageLab Recette QA — Validator & Live Codebase Coverage Auditor
// -----------------------------------------------------------------
// Verifies JSON structure, unique IDs, 100% BES <-> TC traceability, valid sourceFiles,
// and 100% coverage against ImageLab's live registries (19 tools, 35 blend modes,
// 45 GPU filters, 16 brush presets, 24 RAW formats, 12 studio dialogs).

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const SKILL_ROOT = resolve(__dirname, '..')
const REPO_ROOT = resolve(SKILL_ROOT, '..', '..', '..')
const DATA_DIR = join(SKILL_ROOT, 'data')

const VALID_PRIORITIES = new Set(['P0', 'P1', 'P2', 'P3'])
const VALID_TYPES = new Set([
	'nominal',
	'limite',
	'erreur',
	'undo-redo',
	'persistance',
	'a11y-clavier',
	'perf-gpu',
	'securite',
	'interop',
	'visuel',
	'e2e'
])
const VALID_COSTS = new Set(['free', 'byok'])
const VALID_RUNTIMES = new Set(['both', 'web', 'tauri'])
const VALID_AUTOMATION = new Set(['manual', 'auto-js', 'auto-rust', 'hybrid'])
const VALID_STATUS = new Set(['stable', 'beta', 'experimental', 'planned'])
const VALID_BIZ = new Set(['critique', 'haute', 'moyenne'])
const VALID_WORKSPACES = new Set(['shell', 'compose', 'vector', 'generate', 'shoot', 'transverse'])

function readText(rel) {
	return readFileSync(join(REPO_ROOT, rel), 'utf8')
}

function collectLiveRegistries() {
	const toolsSrc = readText('src/lib/toolRegistry.ts')
	const toolsMatch = toolsSrc.match(/ALL_TOOL_IDS[^=]*=\s*\[([\s\S]*?)\]/)?.[1] ?? ''
	const tools = [...toolsMatch.matchAll(/'([^']+)'/g)].map((m) => m[1])

	const blendSrc = readText('src/lib/blendModes.ts')
	const blends = [...blendSrc.matchAll(/^\s+id:\s*'([^']+)'/gm)].map((m) => m[1])

	const fltSrc = readText('src/lib/filterCatalog.ts')
	const fltLines = fltSrc.split(/\r?\n/)
	const filters = []
	for (let i = 0; i < fltLines.length; i++) {
		const m = fltLines[i].match(/^\t\t?id:\s*'([^']+)'/)
		if (!m) continue
		const chunk = fltLines.slice(i, i + 10).join('\n')
		if (/category:\s*'[^']+'/.test(chunk)) filters.push(m[1])
	}

	const brushSrc = readText('src/lib/brush/defaultBrushes.ts')
	const brushes = [
		...brushSrc.matchAll(/id:\s*'([^']+)',\s*\n\s*name:\s*'[^']+',\s*\n\s*folder:\s*'[^']+'/g)
	].map((m) => m[1])

	const rawSrc = readText('src/lib/raw/rawFormats.ts')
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

const errors = []
const warnings = []

const manifestPath = join(DATA_DIR, 'manifest.json')
if (!existsSync(manifestPath)) {
	console.error('Missing data/manifest.json')
	process.exit(1)
}
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))

const seenIds = new Set()
const allNeeds = new Map()
const coveredNeeds = new Set()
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

const WORKSPACE_PERSONA_RE =
	/\b(?:la\s+persona|les\s+personas|persona\s+(?:Composer|Compose|Vecteur|Vector|Générer|Generate|Shoot))\b/i

const CODE_FILE_IN_PROSE_RE = /\b[\w-]+\.(?:tsx?|jsx?|mjs|rs|css)\b/i

const DEV_IDENTIFIER_RE =
	/\b(?:AppBar|ActionBar|ToolRail|ToolOptionsBar|LayersPanel|HistoryPanel|BrushesPanel|ColorPanel|ScopesPanel|ShootSessionPanel|ShootLibraryBar|TetherDeckPanel|TetherLiveViewStage|SpriteWorldInspector|HeroAnchorsStage|AssetCatalogStage|SpritePackGridView|SpriteInspectorView|CloverpatchWorldStage|SpriteStyleBibleView|BatchGridStage|RefsBrandTab|RawDevelopControls|AiStudioTab|DarkroomGradingPanel|ProceduralTimelineBar|DepthSliceGizmo|StudioErrorBoundary|ExportDialog|SettingsDialog|ShortcutsDialog|AboutDialog|NewDocDialog|ConfirmDialog|ConvertLayerDialog|FilterGalleryDialog|BrushStudioDialog|PatternDialog|ProceduralStudioDialog|CropResizeDialog|ShootStageMode|TetherCameraSettings|maskComposite|perceptionAlign|rawFormats|spriteAutotile|spriteRecolor|spriteWorldQa|spriteWorldPipeline|containerWorker|compositorCanvas2d|encodePng16|encodeTiff16Rgb|detectAvifEncodeSupport|triggerAf|cleanBetweenStrokes|applyPerTip|invertForTransparency|taperMinSize|ridgeSharpness|vectorBrushStrokes|isAiGuide|followStroke|smudgeOnly|wetEdges|monoFilterHue|commitLayerSource|continueTurn|window\.__xss|closedby|focusgroup|rAF|hC<=)\b/

const ENGINE_JARGON_RE =
	/\b(?:WebGL2?|GLSL|FBO|RGBA16F|float16|premultiplied|requestAnimationFrame|IndexedDB|localStorage|sessionStorage|HMR|DOM|XSS|pointerdown|pointerup|Cook-Torrance|GGX|Fritsch-Carlson|Casteljau|Kubelka-Munk|Sobel|CIELAB|ONNX|VRAM|NaN|IHDR|IRE|LUT|DnD|BYOK|coalesc\w*|hot-unplug|round-trip|auto-sync|nearest-neighbor|Y-sort\w*|dirty|fallback|flicker|banding|overshoot|FOUC|WCAG|IPC|CLI|SSDP|WPD|PTP|EVF|SSAO|Raymarch\w*|buildup|Canvas2D|PBR|AOV|GPU|CPU|UTF-8|HTTP|React|Tauri|DevTools|console\.log|GC)\b/i

const RAW_HTML_TAG_RE = /<(?:dialog|script|img|foreignObject|a)\b/i

function checkTesterReadable(text, ctx) {
	if (typeof text !== 'string') return
	if (WORKSPACE_PERSONA_RE.test(text)) {
		errors.push(
			`${ctx}: ambiguous workspace wording ("persona") — use "espace de travail" instead`
		)
	}
	const fileMatch = text.match(CODE_FILE_IN_PROSE_RE)
	if (fileMatch) {
		errors.push(
			`${ctx}: code filename "${fileMatch[0]}" in tester prose — keep code paths in sourceFiles/automatedTests only`
		)
	}
	const idMatch = text.match(DEV_IDENTIFIER_RE)
	if (idMatch) {
		errors.push(
			`${ctx}: internal code identifier "${idMatch[0]}" in tester prose — describe the visible UI element in plain French`
		)
	}
	const jargonMatch = text.match(ENGINE_JARGON_RE)
	if (jargonMatch) {
		errors.push(
			`${ctx}: developer/engine jargon "${jargonMatch[0]}" in tester prose — rephrase in plain tester French`
		)
	}
	const tagMatch = text.match(RAW_HTML_TAG_RE)
	if (tagMatch) {
		errors.push(
			`${ctx}: raw HTML tag "${tagMatch[0]}" in tester prose — rephrase in plain tester French`
		)
	}
}

const stats = {
	pages: 0,
	subModules: 0,
	tools: 0,
	features: 0,
	needs: 0,
	tests: 0,
	steps: 0,
	byPriority: { P0: 0, P1: 0, P2: 0, P3: 0 },
	byCost: { free: 0, byok: 0 },
	byType: {}
}

function checkUnique(id, ctx) {
	if (!id || typeof id !== 'string') {
		errors.push(`${ctx}: missing/invalid id`)
		return
	}
	if (seenIds.has(id)) {
		errors.push(`${ctx}: duplicate id "${id}"`)
	}
	seenIds.add(id)
}

for (const file of manifest.files) {
	const fp = join(DATA_DIR, file)
	if (!existsSync(fp)) {
		errors.push(`Missing data file listed in manifest: ${file}`)
		continue
	}
	let doc
	try {
		doc = JSON.parse(readFileSync(fp, 'utf8'))
	} catch (err) {
		errors.push(`${file}: invalid JSON — ${err.message}`)
		continue
	}
	if (doc.schemaVersion !== '1.0.0') errors.push(`${file}: invalid schemaVersion`)
	const page = doc.page
	if (!page) {
		errors.push(`${file}: missing "page" object`)
		continue
	}
	stats.pages++
	checkUnique(page.id, file)
	checkTesterReadable(page.name, `${file} > ${page.id}.name`)
	checkTesterReadable(page.summary, `${file} > ${page.id}.summary`)
	if (!/^P[0-9]+$/.test(page.id)) errors.push(`${file}: bad page id "${page.id}"`)
	if (!VALID_WORKSPACES.has(page.workspace))
		errors.push(`${file}: bad workspace "${page.workspace}"`)
	if (!Array.isArray(page.subModules) || page.subModules.length === 0) {
		errors.push(`${file}: page ${page.id} has no subModules`)
		continue
	}

	for (const sm of page.subModules) {
		stats.subModules++
		checkUnique(sm.id, `${file} > ${page.id}`)
		checkTesterReadable(sm.name, `${sm.id}.name`)
		checkTesterReadable(sm.description, `${sm.id}.description`)
		if (!/^SM-[0-9]+\.[0-9]+$/.test(sm.id)) errors.push(`${file}: bad subModule id "${sm.id}"`)
		if (!Array.isArray(sm.tools) || sm.tools.length === 0) {
			errors.push(`${file} > ${sm.id}: no tools`)
			continue
		}
		for (const tl of sm.tools) {
			stats.tools++
			checkUnique(tl.id, `${file} > ${sm.id}`)
			checkTesterReadable(tl.name, `${tl.id}.name`)
			checkTesterReadable(tl.description, `${tl.id}.description`)
			if (!/^TL-[0-9]+\.[0-9]+\.[0-9]+$/.test(tl.id)) errors.push(`${file}: bad tool id "${tl.id}"`)
			if (!Array.isArray(tl.features) || tl.features.length === 0) {
				errors.push(`${file} > ${tl.id}: no features`)
				continue
			}
			for (const ft of tl.features) {
				stats.features++
				checkUnique(ft.id, `${file} > ${tl.id}`)
				checkTesterReadable(ft.name, `${ft.id}.name`)
				checkTesterReadable(ft.summary, `${ft.id}.summary`)
				if (!/^FT-[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/.test(ft.id)) {
					errors.push(`${file}: bad feature id "${ft.id}"`)
				}
				if (!VALID_STATUS.has(ft.status)) errors.push(`${ft.id}: invalid status "${ft.status}"`)
				if (!Array.isArray(ft.sourceFiles) || ft.sourceFiles.length === 0) {
					errors.push(`${ft.id}: missing sourceFiles`)
				} else {
					for (const sf of ft.sourceFiles) {
						if (!existsSync(join(REPO_ROOT, sf))) {
							errors.push(`${ft.id}: sourceFile not found in repo: "${sf}"`)
						}
					}
				}
				if (Array.isArray(ft.automatedTests)) {
					for (const tf of ft.automatedTests) {
						if (!existsSync(join(REPO_ROOT, tf))) {
							errors.push(`${ft.id}: automatedTest file not found: "${tf}"`)
						}
					}
				}
				if (ft.coverageRefs) {
					for (const key of Object.keys(covered)) {
						const arr = ft.coverageRefs[key]
						if (Array.isArray(arr)) {
							if (arr.length > 1) {
								errors.push(
									`${ft.id}: coverageRefs.${key} aggregates ${arr.length} items (${arr.join(', ')}) — atomic QA enforces 1 item max per feature`
								)
							}
							for (const item of arr) {
								if (coveredOwners[key].has(item)) {
									errors.push(
										`${ft.id}: duplicate coverageRefs.${key} "${item}" (already owned by ${coveredOwners[key].get(item)})`
									)
								} else {
									coveredOwners[key].set(item, ft.id)
								}
								covered[key].add(item)
							}
						}
					}
				}
				if (!Array.isArray(ft.userNeeds) || ft.userNeeds.length === 0) {
					errors.push(`${ft.id}: must declare at least 1 userNeed`)
				} else {
					for (const need of ft.userNeeds) {
						stats.needs++
						checkUnique(need.id, ft.id)
						checkTesterReadable(need.story, `${need.id}.story`)
						if (!/^BES-[A-Z0-9]+-[0-9]{3}$/.test(need.id)) {
							errors.push(`${ft.id}: bad need id "${need.id}"`)
						}
						if (!VALID_BIZ.has(need.businessValue)) {
							errors.push(`${need.id}: invalid businessValue "${need.businessValue}"`)
						}
						if (!Array.isArray(need.acceptanceCriteria) || need.acceptanceCriteria.length === 0) {
							errors.push(`${need.id}: empty acceptanceCriteria`)
						} else {
							for (const ac of need.acceptanceCriteria) {
								checkTesterReadable(ac, `${need.id}.acceptanceCriteria`)
							}
						}
						allNeeds.set(need.id, { file, featureId: ft.id })
					}
				}
				if (!Array.isArray(ft.tests) || ft.tests.length === 0) {
					errors.push(`${ft.id}: must declare at least 1 test case`)
				} else {
					for (const tc of ft.tests) {
						stats.tests++
						checkUnique(tc.id, ft.id)
						checkTesterReadable(tc.title, `${tc.id}.title`)
						checkTesterReadable(tc.expectedResult, `${tc.id}.expectedResult`)
						if (!/^TC-[A-Z0-9]+-[0-9]{3}$/.test(tc.id)) {
							errors.push(`${ft.id}: bad test id "${tc.id}"`)
						}
						if (!VALID_PRIORITIES.has(tc.priority)) errors.push(`${tc.id}: bad priority`)
						else stats.byPriority[tc.priority]++
						if (!VALID_TYPES.has(tc.type)) errors.push(`${tc.id}: bad type "${tc.type}"`)
						else stats.byType[tc.type] = (stats.byType[tc.type] ?? 0) + 1
						if (!VALID_COSTS.has(tc.cost)) errors.push(`${tc.id}: bad cost`)
						else stats.byCost[tc.cost]++
						if (!VALID_RUNTIMES.has(tc.runtime)) errors.push(`${tc.id}: bad runtime`)
						if (!VALID_AUTOMATION.has(tc.automation)) errors.push(`${tc.id}: bad automation`)
						if (!Array.isArray(tc.needIds) || tc.needIds.length === 0) {
							errors.push(`${tc.id}: missing needIds`)
						}
						if (!Array.isArray(tc.preconditions) || tc.preconditions.length === 0) {
							errors.push(`${tc.id}: missing preconditions`)
						} else {
							for (const pre of tc.preconditions) {
								checkTesterReadable(pre, `${tc.id}.preconditions`)
							}
						}
						if (!Array.isArray(tc.steps) || tc.steps.length === 0) {
							errors.push(`${tc.id}: missing steps`)
						} else {
							stats.steps += tc.steps.length
							for (const st of tc.steps) {
								if (!st.action || !st.expected) errors.push(`${tc.id}: incomplete step`)
								checkTesterReadable(st.action, `${tc.id}.steps.action`)
								checkTesterReadable(st.expected, `${tc.id}.steps.expected`)
							}
						}
						if (Array.isArray(tc.edgeCases)) {
							for (const ec of tc.edgeCases) {
								checkTesterReadable(ec, `${tc.id}.edgeCases`)
							}
						}
						if (!tc.expectedResult || tc.expectedResult.length < 8) {
							errors.push(`${tc.id}: missing expectedResult`)
						}
						if (tc.automatedRef) {
							const refFile = tc.automatedRef.split(/\s*->\s*|#/)[0].trim()
							if (!existsSync(join(REPO_ROOT, refFile))) {
								errors.push(`${tc.id}: automatedRef file not found: "${refFile}"`)
							}
						}
					}
				}
			}
		}
	}
}

// Second pass: verify every TC.needIds resolves to an existing BES-* and every BES-* has >= 1 TC
for (const file of manifest.files) {
	const fp = join(DATA_DIR, file)
	if (!existsSync(fp)) continue
	let doc
	try {
		doc = JSON.parse(readFileSync(fp, 'utf8'))
	} catch {
		continue
	}
	for (const sm of doc.page?.subModules ?? []) {
		for (const tl of sm.tools ?? []) {
			for (const ft of tl.features ?? []) {
				for (const tc of ft.tests ?? []) {
					for (const nid of tc.needIds ?? []) {
						if (!allNeeds.has(nid)) {
							errors.push(`${tc.id}: references unknown needId "${nid}"`)
						} else {
							coveredNeeds.add(nid)
						}
					}
				}
			}
		}
	}
}

for (const [nid, meta] of allNeeds.entries()) {
	if (!coveredNeeds.has(nid)) {
		errors.push(`Orphan userNeed "${nid}" in ${meta.file} (${meta.featureId}) has 0 linked tests`)
	}
}

// Third pass: live codebase coverage drift check
const live = collectLiveRegistries()
const coverageSummary = {}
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

console.log('=== ImageLab Recette QA Audit ===')
console.log(
	JSON.stringify({ stats, coverageSummary, warnings, errorCount: errors.length }, null, 2)
)
if (errors.length > 0) {
	console.error('\nVALIDATION ERRORS:')
	for (const err of errors) console.error(`  ✖ ${err}`)
	process.exit(1)
}
console.log(
	'\n✔ Recette QA schema, traceability (100% BES <-> TC), source paths, and live codebase coverage PASSED.'
)
