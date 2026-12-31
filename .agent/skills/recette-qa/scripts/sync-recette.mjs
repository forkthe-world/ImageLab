// ImageLab Recette QA — Git-Friendly JSON Sync Bridge (Zero-Dep Node ESM)
// -----------------------------------------------------------------------
// Persists lightweight campaign files to `.agent/skills/recette-qa/campaigns/<id>.json`
// and structural catalog edits back to `data/meta.json` + `data/pages/XX-*.json`,
// then immediately recompiles `recette-studio.html` and `recette-index.md`.
//
// CLI usage:
//   node .agent/skills/recette-qa/scripts/sync-recette.mjs path/to/campaign-or-snapshot.json
//   node .agent/skills/recette-qa/scripts/sync-recette.mjs path/to/snapshot.json --with-catalog

import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
	ACTIVE_CAMPAIGN_FILE,
	CAMPAIGNS_DIR,
	atomicWriteText,
	compileAll
} from './build-recette-html.mjs'
import { DATA_DIR, PAGES_DIR, REPO_ROOT, validateCatalog } from './validate-recette.mjs'

const SAFE_ID_RE = /[^a-zA-Z0-9_-]+/g

export function sanitizeId(raw, fallback = 'campaign') {
	const cleaned = String(raw || '')
		.trim()
		.replace(SAFE_ID_RE, '-')
		.replace(/^-+|-+$/g, '')
	return cleaned.slice(0, 80) || fallback
}

export function nowIso() {
	return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
}

function slugify(text) {
	return (
		String(text || '')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 48) || 'page'
	)
}

export function saveCampaignsToRepo(campaigns, activeCampaignId = null, { recompile = true } = {}) {
	if (!Array.isArray(campaigns) || campaigns.length === 0) {
		throw new Error('campaigns must be a non-empty array')
	}
	mkdirSync(CAMPAIGNS_DIR, { recursive: true })
	const ts = nowIso()
	const savedFiles = []
	const validIds = []

	for (const camp of campaigns) {
		if (!camp || typeof camp !== 'object' || !camp.id) continue
		const cid = sanitizeId(camp.id)
		validIds.push(cid)
		const cleanCamp = {
			id: cid,
			name: String(camp.name || cid),
			createdAt: String(camp.createdAt || ts.slice(0, 10)),
			updatedAt: ts,
			tester: String(camp.tester || ''),
			build: String(camp.build || ''),
			results: camp.results && typeof camp.results === 'object' ? camp.results : {},
			bugs: Array.isArray(camp.bugs) ? camp.bugs : []
		}
		const doc = {
			schemaVersion: '2.0.0',
			exportedAt: ts,
			campaign: cleanCamp
		}
		const target = join(CAMPAIGNS_DIR, `${cid}.json`)
		atomicWriteText(target, JSON.stringify(doc, null, '\t') + '\n')
		savedFiles.push(relative(REPO_ROOT, target).replace(/\\/g, '/'))
	}

	let chosenActive = activeCampaignId ? sanitizeId(activeCampaignId) : validIds[0] || null
	if (chosenActive && validIds.length > 0 && !validIds.includes(chosenActive)) {
		chosenActive = validIds[0]
	}
	if (chosenActive) {
		atomicWriteText(
			ACTIVE_CAMPAIGN_FILE,
			JSON.stringify({ activeCampaignId: chosenActive, updatedAt: ts }, null, '\t') + '\n'
		)
		savedFiles.push(relative(REPO_ROOT, ACTIVE_CAMPAIGN_FILE).replace(/\\/g, '/'))
	}

	let buildInfo = { ok: true }
	if (recompile) buildInfo = compileAll({ check: false })

	return {
		ok: Boolean(buildInfo.ok),
		updatedAt: ts,
		activeCampaignId: chosenActive,
		savedFiles,
		build: {
			ok: Boolean(buildInfo.ok),
			htmlSizeKb: buildInfo.htmlSizeKb,
			errors: buildInfo.errors || []
		}
	}
}

export function saveCatalogToRepo(catalog, { recompile = true } = {}) {
	if (!catalog || typeof catalog !== 'object' || !Array.isArray(catalog.pages)) {
		throw new Error('Invalid catalog payload')
	}
	const report = validateCatalog(catalog, { checkCodebase: false, checkReadability: false })
	if (!report.valid) {
		return { ok: false, errors: report.errors, savedFiles: [] }
	}

	mkdirSync(PAGES_DIR, { recursive: true })
	const existingMap = new Map()
	for (const file of readdirSync(PAGES_DIR).sort()) {
		if (!file.endsWith('.json')) continue
		try {
			const full = join(PAGES_DIR, file)
			const pdoc = JSON.parse(readFileSync(full, 'utf8'))
			if (pdoc?.id) existingMap.set(String(pdoc.id), full)
		} catch {
			// Skip unreadable file
		}
	}

	const ts = nowIso()
	const savedFiles = []
	const metaObj = { ...(catalog.meta || {}), updatedAt: ts.slice(0, 10) }
	const metaDoc = { schemaVersion: catalog.schemaVersion || '2.0.0', meta: metaObj }
	const metaPath = join(DATA_DIR, 'meta.json')
	atomicWriteText(metaPath, JSON.stringify(metaDoc, null, '\t') + '\n')
	savedFiles.push(relative(REPO_ROOT, metaPath).replace(/\\/g, '/'))

	catalog.pages.forEach((page, idx) => {
		const pid = String(page.id || `PG-${String(idx + 1).padStart(2, '0')}`)
		let target = existingMap.get(pid)
		if (!target) {
			const numMatch = pid.match(/(\d+)/)
			const numPrefix = String(numMatch ? Number(numMatch[1]) : idx + 1).padStart(2, '0')
			const slug = slugify(page.code || page.title || pid)
			target = join(PAGES_DIR, `${numPrefix}-${slug}.json`)
		}
		const content = JSON.stringify(page, null, '\t') + '\n'
		if (!existsSync(target) || readFileSync(target, 'utf8') !== content) {
			atomicWriteText(target, content)
			savedFiles.push(relative(REPO_ROOT, target).replace(/\\/g, '/'))
		}
	})

	let buildInfo = { ok: true }
	if (recompile) buildInfo = compileAll({ check: false })

	return {
		ok: Boolean(buildInfo.ok),
		updatedAt: ts,
		savedFiles,
		build: {
			ok: Boolean(buildInfo.ok),
			htmlSizeKb: buildInfo.htmlSizeKb,
			errors: buildInfo.errors || []
		}
	}
}

export function savePvMarkdown(campaignId, markdownText) {
	const cid = sanitizeId(campaignId, 'recette')
	const target = join(CAMPAIGNS_DIR, `pv-${cid}.md`)
	atomicWriteText(target, `${String(markdownText || '').trimEnd()}\n`)
	return {
		ok: true,
		updatedAt: nowIso(),
		savedFile: relative(REPO_ROOT, target).replace(/\\/g, '/')
	}
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url
if (isMain) {
	const args = process.argv.slice(2)
	const withCatalog = args.includes('--with-catalog')
	const fileArg = args.find((a) => !a.startsWith('-'))
	if (!fileArg || !existsSync(resolve(fileArg))) {
		console.error(
			'Usage: node .agent/skills/recette-qa/scripts/sync-recette.mjs <snapshot-or-campaign.json> [--with-catalog]'
		)
		process.exit(2)
	}
	const payload = JSON.parse(readFileSync(resolve(fileArg), 'utf8'))
	const saved = []

	if (withCatalog || (payload.pages && !payload.campaigns && !payload.campaign)) {
		const cat = payload.catalog || payload
		const res = saveCatalogToRepo(cat, { recompile: false })
		if (!res.ok) {
			console.error('Catalog validation failed:', res.errors?.slice(0, 20))
			process.exit(1)
		}
		saved.push(...res.savedFiles)
	}

	const camps = Array.isArray(payload.campaigns)
		? payload.campaigns
		: payload.campaign
			? [payload.campaign]
			: payload.id && payload.results
				? [payload]
				: []
	if (camps.length > 0) {
		const res = saveCampaignsToRepo(camps, payload.activeCampaignId || camps[0].id, {
			recompile: false
		})
		saved.push(...res.savedFiles)
	}

	const build = compileAll({ check: false })
	if (!build.ok) {
		console.error('Rebuild failed:', build.errors)
		process.exit(1)
	}
	console.log(
		`✔ Synced ${saved.length} JSON file(s) and rebuilt recette-studio.html (${build.htmlSizeKb} KB):`
	)
	for (const f of saved) console.log(`  - ${f}`)
}
