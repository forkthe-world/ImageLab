// ImageLab Recette QA — Standalone Atelier Frosted Glass Workbench Compiler
// -------------------------------------------------------------------------
// Validates modular data/meta.json + data/pages/*.json + campaigns/*.json, then compiles:
// 1. `.agent/skills/recette-qa/recette-studio.html` (standalone offline HTML5 workbench)
// 2. `.agent/skills/recette-qa/data/imagelab-recette.compiled.json` (canonical JSON bundle)
// 3. `.agent/skills/recette-qa/recette-index.md` (clean Git-readable Markdown overview & RTM)
//
// Usage:
//   node .agent/skills/recette-qa/scripts/build-recette-html.mjs
//   node .agent/skills/recette-qa/scripts/build-recette-html.mjs --check

import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	writeFileSync
} from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
	DATA_DIR,
	REPO_ROOT,
	SKILL_ROOT,
	loadModularCatalog,
	validateCatalog
} from './validate-recette.mjs'

export const TEMPLATE_HTML_PATH = join(SKILL_ROOT, 'workbench', 'recette-workbench.template.html')
export const COMPILED_JSON_PATH = join(DATA_DIR, 'imagelab-recette.compiled.json')
export const CAMPAIGNS_DIR = join(SKILL_ROOT, 'campaigns')
export const ACTIVE_CAMPAIGN_FILE = join(CAMPAIGNS_DIR, 'active.json')
export const OUT_HTML_PATH = join(SKILL_ROOT, 'recette-studio.html')
export const OUT_MD_PATH = join(SKILL_ROOT, 'recette-index.md')

const EMBED_DATA_PLACEHOLDER = '/*__IMAGELAB_RECETTE_DATA_JSON__*/ null'
const EMBED_CAMPAIGNS_PLACEHOLDER = '/*__IMAGELAB_RECETTE_CAMPAIGNS_JSON__*/ null'
const EMBED_COVERAGE_PLACEHOLDER = '/*__IMAGELAB_RECETTE_COVERAGE_JSON__*/ null'
const EMBED_LOGO_PLACEHOLDER = '<!--__IMAGELAB_LOGO_TAG__-->'
const EMBED_FAVICON_PLACEHOLDER = '<!--__IMAGELAB_FAVICON_TAG__-->'

export function atomicWriteText(targetPath, content) {
	mkdirSync(resolve(targetPath, '..'), { recursive: true })
	const tmp = `${targetPath}.tmp`
	writeFileSync(tmp, content, 'utf8')
	renameSync(tmp, targetPath)
}

function parseTs(raw) {
	if (!raw || typeof raw !== 'string') return 0
	const ms = Date.parse(raw.replace(' ', 'T'))
	return Number.isFinite(ms) ? ms : 0
}

export function loadEmbeddedCampaigns(campaignsDir = CAMPAIGNS_DIR) {
	if (!existsSync(campaignsDir)) return { activeCampaignId: null, campaigns: [] }
	const bestById = new Map()

	for (const file of readdirSync(campaignsDir).sort()) {
		if (!file.endsWith('.json') || file === 'active.json') continue
		// Skip unmigrated legacy v1 campaign files once migrated v2 exists
		if (file === 'pass-1-chrome-qa-2026-12-24.json') continue
		let data
		try {
			data = JSON.parse(readFileSync(join(campaignsDir, file), 'utf8'))
		} catch {
			continue
		}
		const exportedTs = parseTs(String(data.updatedAt || data.exportedAt || ''))
		const rawCamps = []
		if (data.campaign && typeof data.campaign === 'object') rawCamps.push(data.campaign)
		else if (Array.isArray(data.campaigns)) rawCamps.push(...data.campaigns)
		else if (data.id && data.results) rawCamps.push(data)

		for (const camp of rawCamps) {
			if (!camp || !camp.id) continue
			const cid = String(camp.id)
			const ts = Math.max(exportedTs, parseTs(String(camp.updatedAt || '')))
			const rCount = Object.keys(camp.results || {}).length
			const prev = bestById.get(cid)
			if (!prev || ts > prev.ts || (ts === prev.ts && rCount > prev.rCount)) {
				bestById.set(cid, { ts, rCount, camp })
			}
		}
	}

	const ordered = [...bestById.values()].sort((a, b) => b.ts - a.ts || b.rCount - a.rCount)
	const campaigns = ordered.map((x) => x.camp)

	let preferredActive = null
	const activePath = join(campaignsDir, 'active.json')
	if (existsSync(activePath)) {
		try {
			const ad = JSON.parse(readFileSync(activePath, 'utf8'))
			if (
				typeof ad.activeCampaignId === 'string' &&
				campaigns.some((c) => c.id === ad.activeCampaignId)
			) {
				preferredActive = ad.activeCampaignId
			}
		} catch {
			// Ignore malformed active.json
		}
	}
	const activeCampaignId = preferredActive || (campaigns[0]?.id ?? null)
	return { activeCampaignId, campaigns }
}

function safeJsonForScriptTag(obj) {
	return JSON.stringify(obj)
		.replace(/<\//g, '<\\/')
		.replace(/\u2028/g, '\\u2028')
		.replace(/\u2029/g, '\\u2029')
}

function renderMarkdownIndex(catalog, report, embeddedCampaigns) {
	const meta = catalog.meta
	const s = report.stats
	const lines = [
		`# ${meta.project} — Cahier de Recette & Matrice RTM`,
		'',
		`> **Campagne :** ${meta.campaign} | **Version :** \`${meta.version}\` | **Mise à jour :** \`${meta.updatedAt}\``,
		'> **Workbench Interactif (100 % Offline) :** Ouvrir [recette-studio.html](./recette-studio.html) directement dans votre navigateur (ou lancer `npm run recette:sync` pour sauvegarder chaque clic dans les JSON Git).',
		'> **Source JSON Canonique :** [imagelab-recette.compiled.json](./data/imagelab-recette.compiled.json)',
		'> **Campagnes versionnées Git :** `.agent/skills/recette-qa/campaigns/*.json`',
		'',
		'## Synthèse Quantitative de Couverture',
		'',
		'| Métrique | Total |',
		'| :--- | ---: |',
		`| Grandes Pages (\`PG-*\`) | **${s.pages}** |`,
		`| Sous-Modules (\`SM-*\`) | **${s.submodules}** |`,
		`| Outils / Composants (\`TL-*\`) | **${s.tools}** |`,
		`| Features Atomiques (\`FT-*\`) | **${s.features}** |`,
		`| Besoins Utilisateurs (\`REQ-*\`) | **${s.requirements}** |`,
		`| Critères Gherkin (\`AC-*\`) | **${s.acceptanceCriteria}** |`,
		`| Cas de Test Fonctionnels (\`TC-*\`) | **${s.tests}** |`,
		`| Étapes de Vérification Pas-à-Pas | **${s.steps}** |`,
		''
	]

	const active =
		(embeddedCampaigns.campaigns || []).find((c) => c.id === embeddedCampaigns.activeCampaignId) ||
		embeddedCampaigns.campaigns?.[0]
	if (active) {
		const counts = { pass: 0, fail: 0, blocked: 0, skipped: 0 }
		for (const item of Object.values(active.results || {})) {
			if (item && counts[item.status] !== undefined) counts[item.status]++
		}
		const executed = counts.pass + counts.fail + counts.blocked + counts.skipped
		const bugs = active.bugs || []
		const openBugs = bugs.filter((b) => !['corrige', 'ferme'].includes(b.status)).length
		lines.push(
			'## Avancement de la Campagne Active',
			'',
			`- **Campagne :** \`${active.id}\` — **${active.name}** (Build : \`${active.build || meta.version}\`)`,
			`- **Exécution :** **${executed} / ${s.tests}** tests exécutés (\`pass\`: **${counts.pass}** · \`fail\`: **${counts.fail}** · \`blocked\`: **${counts.blocked}** · \`skipped\`: **${counts.skipped}**)`,
			`- **Anomalies suivies :** **${bugs.length}** au total (**${openBugs}** ouvertes)`,
			''
		)
	}

	const cov = report.coverageSummary || {}
	if (Object.keys(cov).length > 0) {
		lines.push(
			'## Couverture Automatique du Codebase (6 Registres Live)',
			'',
			'| Registre | Couvert | Total | Statut |',
			'| :--- | ---: | ---: | :--- |',
			...Object.entries(cov).map(
				([k, v]) =>
					`| \`${k}\` | ${v.covered} | ${v.total} | ${v.covered === v.total ? '100 % OK' : 'INCOMPLET'} |`
			),
			''
		)
	}

	lines.push(
		'## Cartographie des Grandes Pages',
		'',
		'| ID | Grande Page | Plan | Sous-Modules | Outils | Features | Besoins (`REQ`) | Tests (`TC`) |',
		'| :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: |',
		...report.pages.map(
			(p) =>
				`| \`${p.id}\` | **${p.title}** | \`${p.plane}\` | ${p.submodules} | ${p.tools} | ${p.features} | ${p.requirements} | ${p.tests} |`
		),
		'',
		'## Critères Go / No-Go',
		'',
		`- **Tests P0 (Bloquants) :** \`${meta.releaseGates.minP0PassRate}%\` de réussite obligatoire`,
		`- **Tests P1 (Critiques) :** \`>= ${meta.releaseGates.minP1PassRate}%\` de réussite`,
		`- **Anomalies Bloquantes / Critiques ouvertes :** \`${meta.releaseGates.maxOpenBlockerBugs}\` / \`${meta.releaseGates.maxOpenCriticalBugs}\` maximum`,
		'- **Couverture codebase 6 registres :** `100 %` obligatoire',
		'',
		'---',
		'*Généré automatiquement par `.agent/skills/recette-qa/scripts/build-recette-html.mjs`. Ne pas éditer manuellement.*',
		''
	)
	return lines.join('\n')
}

export function compileAll({ check = false } = {}) {
	const catalog = loadModularCatalog(DATA_DIR)
	const report = validateCatalog(catalog, { checkCodebase: true, checkReadability: true })
	if (!report.valid) {
		return { ok: false, errors: report.errors, report }
	}
	if (!existsSync(TEMPLATE_HTML_PATH)) {
		return { ok: false, errors: [`Missing template: ${TEMPLATE_HTML_PATH}`], report }
	}

	let templateHtml = readFileSync(TEMPLATE_HTML_PATH, 'utf8')
	if (!templateHtml.includes(EMBED_DATA_PLACEHOLDER)) {
		return {
			ok: false,
			errors: [`Template missing placeholder: ${EMBED_DATA_PLACEHOLDER}`],
			report
		}
	}

	const logoPath = join(REPO_ROOT, 'public', 'icons', 'logo-app@64.png')
	const logoDataUri = existsSync(logoPath)
		? `data:image/png;base64,${readFileSync(logoPath).toString('base64')}`
		: ''
	const logoTag = logoDataUri
		? `<img class="brand-logo-img" src="${logoDataUri}" alt="" width="20" height="20" />`
		: `<span class="brand-mark" aria-hidden="true">IL</span>`
	const faviconTag = logoDataUri ? `<link rel="icon" type="image/png" href="${logoDataUri}" />` : ''

	const embeddedCampaigns = loadEmbeddedCampaigns(CAMPAIGNS_DIR)
	const compiledJsonStr = JSON.stringify(catalog, null, '\t') + '\n'

	let compiledHtml = templateHtml
		.replace(EMBED_FAVICON_PLACEHOLDER, faviconTag)
		.replace(EMBED_LOGO_PLACEHOLDER, logoTag)
		.replace(EMBED_DATA_PLACEHOLDER, safeJsonForScriptTag(catalog))
		.replace(EMBED_CAMPAIGNS_PLACEHOLDER, safeJsonForScriptTag(embeddedCampaigns))
		.replace(EMBED_COVERAGE_PLACEHOLDER, safeJsonForScriptTag(report.coverageSummary))

	const compiledMd = renderMarkdownIndex(catalog, report, embeddedCampaigns)
	const targets = [
		[COMPILED_JSON_PATH, compiledJsonStr],
		[OUT_HTML_PATH, compiledHtml],
		[OUT_MD_PATH, compiledMd]
	]

	const htmlSizeKb = Number((Buffer.byteLength(compiledHtml, 'utf8') / 1024).toFixed(1))

	if (check) {
		const stale = []
		for (const [p, expected] of targets) {
			if (!existsSync(p) || readFileSync(p, 'utf8') !== expected) {
				stale.push(relative(REPO_ROOT, p).replace(/\\/g, '/'))
			}
		}
		return {
			ok: stale.length === 0,
			stale,
			report,
			htmlSizeKb,
			campaignsCount: embeddedCampaigns.campaigns.length
		}
	}

	for (const [p, content] of targets) atomicWriteText(p, content)
	return {
		ok: true,
		report,
		htmlSizeKb,
		campaignsCount: embeddedCampaigns.campaigns.length,
		activeCampaignId: embeddedCampaigns.activeCampaignId
	}
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url
if (isMain) {
	const check = process.argv.includes('--check')
	const info = compileAll({ check })
	if (!info.ok) {
		if (info.stale?.length) {
			console.error('Recette compiled artifacts out of sync:', info.stale.join(', '))
		} else {
			console.error(`Build FAILED (${info.errors?.length || 0} error(s)):`)
			for (const e of (info.errors || []).slice(0, 30)) console.error(`  ✖ ${e}`)
		}
		process.exit(1)
	}
	if (check) {
		console.log('✔ ImageLab Recette compiled JSON, HTML workbench & Markdown index are in sync.')
		process.exit(0)
	}
	const s = info.report.stats
	console.log(
		`✔ Built standalone ${OUT_HTML_PATH} (${info.htmlSizeKb} KB): ${s.pages} pages, ${s.submodules} submodules, ${s.tools} tools, ${s.features} features, ${s.requirements} REQs, ${s.acceptanceCriteria} ACs, ${s.tests} TCs (${s.steps} steps), ${info.campaignsCount} embedded campaign(s).`
	)
}
