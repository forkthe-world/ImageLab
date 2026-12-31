// ImageLab Recette QA — Zero-Dependency Local Live Git-Sync Server (127.0.0.1:4399)
// ----------------------------------------------------------------------------------
// Serves `recette-studio.html` on http://127.0.0.1:4399/ and persists every browser click
// (verdicts, step checks, notes, bugs, campaigns, and structural edits) directly into
// Git-tracked JSON files and recompiles the standalone HTML immediately.
//
// Usage:
//   node .agent/skills/recette-qa/scripts/serve-workbench.mjs [--port 4399] [--no-open]

import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { OUT_HTML_PATH, compileAll, loadEmbeddedCampaigns } from './build-recette-html.mjs'
import { nowIso, saveCampaignsToRepo, saveCatalogToRepo, savePvMarkdown } from './sync-recette.mjs'
import { DATA_DIR, REPO_ROOT, loadModularCatalog } from './validate-recette.mjs'

const MAX_BODY_BYTES = 20 * 1024 * 1024
const args = process.argv.slice(2)
const portIdx = args.indexOf('--port')
const port = portIdx >= 0 && args[portIdx + 1] ? Number(args[portIdx + 1]) : 4399
const noOpen = args.includes('--no-open')

const boot = compileAll({ check: false })
if (!boot.ok) {
	console.error('[recette-sync] Build validation failed:', boot.errors)
	process.exit(1)
}

function sendCors(res) {
	res.setHeader('Access-Control-Allow-Origin', '*')
	res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
	res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
}

function sendJson(res, status, obj) {
	const raw = Buffer.from(JSON.stringify(obj), 'utf8')
	sendCors(res)
	res.writeHead(status, {
		'Content-Type': 'application/json; charset=utf-8',
		'Cache-Control': 'no-store',
		'Content-Length': raw.length
	})
	res.end(raw)
}

function readJsonBody(req) {
	return new Promise((resolveBody, rejectBody) => {
		const chunks = []
		let total = 0
		req.on('data', (chunk) => {
			total += chunk.length
			if (total > MAX_BODY_BYTES) {
				rejectBody(new Error('Body too large'))
				req.destroy()
				return
			}
			chunks.push(chunk)
		})
		req.on('end', () => {
			try {
				const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
				if (!parsed || typeof parsed !== 'object') {
					rejectBody(new Error('JSON body must be an object'))
					return
				}
				resolveBody(parsed)
			} catch (err) {
				rejectBody(err)
			}
		})
		req.on('error', rejectBody)
	})
}

function openBrowser(url) {
	if (process.platform === 'win32') {
		spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref()
	} else if (process.platform === 'darwin') {
		spawn('open', [url], { detached: true, stdio: 'ignore' }).unref()
	} else {
		spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref()
	}
}

const server = createServer(async (req, res) => {
	const urlPath = (req.url || '/').split('?')[0]

	if (req.method === 'OPTIONS') {
		sendCors(res)
		res.writeHead(204)
		res.end()
		return
	}

	if (req.method === 'GET') {
		if (urlPath === '/favicon.ico') {
			res.writeHead(204)
			res.end()
			return
		}

		if (urlPath === '/' || urlPath === '/index.html' || urlPath === '/recette-studio.html') {
			if (!existsSync(OUT_HTML_PATH)) compileAll({ check: false })
			const htmlBytes = readFileSync(OUT_HTML_PATH)
			res.writeHead(200, {
				'Content-Type': 'text/html; charset=utf-8',
				'Cache-Control': 'no-store',
				'Content-Length': htmlBytes.length
			})
			res.end(htmlBytes)
			return
		}

		if (urlPath === '/api/recette/health') {
			sendJson(res, 200, {
				ok: true,
				mode: 'live-git-sync',
				repoRoot: REPO_ROOT,
				campaignsDir: '.agent/skills/recette-qa/campaigns',
				pagesDir: '.agent/skills/recette-qa/data/pages',
				updatedAt: nowIso()
			})
			return
		}

		if (urlPath === '/api/recette/state') {
			const catalog = loadModularCatalog(DATA_DIR)
			const campBundle = loadEmbeddedCampaigns()
			sendJson(res, 200, {
				ok: true,
				catalog,
				activeCampaignId: campBundle.activeCampaignId,
				campaigns: campBundle.campaigns,
				updatedAt: nowIso()
			})
			return
		}

		sendJson(res, 404, { ok: false, error: `Not found: ${urlPath}` })
		return
	}

	if (req.method === 'POST') {
		let body
		try {
			body = await readJsonBody(req)
		} catch (err) {
			sendJson(res, 400, { ok: false, error: err.message })
			return
		}

		if (urlPath === '/api/recette/save-campaigns') {
			try {
				const result = saveCampaignsToRepo(body.campaigns, body.activeCampaignId, {
					recompile: true
				})
				sendJson(res, result.ok ? 200 : 422, result)
			} catch (err) {
				sendJson(res, 400, { ok: false, error: err.message })
			}
			return
		}

		if (urlPath === '/api/recette/save-catalog') {
			try {
				const catalog = body.catalog || body
				const result = saveCatalogToRepo(catalog, { recompile: true })
				sendJson(res, result.ok ? 200 : 422, result)
			} catch (err) {
				sendJson(res, 400, { ok: false, error: err.message })
			}
			return
		}

		if (urlPath === '/api/recette/export-pv') {
			try {
				const result = savePvMarkdown(body.campaignId || 'recette', body.markdown || '')
				sendJson(res, 200, result)
			} catch (err) {
				sendJson(res, 400, { ok: false, error: err.message })
			}
			return
		}

		sendJson(res, 404, { ok: false, error: `Not found: ${urlPath}` })
		return
	}

	sendJson(res, 405, { ok: false, error: 'Method not allowed' })
})

server.listen(port, '127.0.0.1', () => {
	const url = `http://127.0.0.1:${port}/`
	console.log(`[recette-sync] ImageLab Recette Live Git-Sync Workbench ready at ${url}`)
	console.log(
		'[recette-sync] Every edit writes directly to .agent/skills/recette-qa/campaigns/*.json & recompiles recette-studio.html.'
	)
	console.log('[recette-sync] Press Ctrl+C to stop.')
	if (!noOpen) setTimeout(() => openBrowser(url), 350)
})
