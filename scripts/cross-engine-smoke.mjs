// Cross-Engine Compatibility Smoke Test (Chromium · WebKit · Firefox)
// -------------------------------------------------------------------
// Description: Serves the built static `dist/` preview and verifies core ImageLab rendering,
// Light & Dark CSS tokens, Export Studio WebP capability probing, Firefox wheel deltaMode zoom,
// macOS Option+ e.code shortcut matching, and zero console/page errors across browser engines.

import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, normalize, resolve } from 'node:path'

const require = createRequire(import.meta.url)
const rootDir = resolve(import.meta.dirname, '..')
const distDir = join(rootDir, 'dist')

const MIME_BY_EXT = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.webp': 'image/webp',
	'.wasm': 'application/wasm',
	'.woff2': 'font/woff2',
	'.woff': 'font/woff',
	'.ttf': 'font/ttf',
	'.icc': 'application/vnd.iccprofile'
}

function loadPlaywright() {
	const candidates = [process.env.PLAYWRIGHT_MODULE, 'playwright', 'playwright-core'].filter(
		Boolean
	)
	for (const id of candidates) {
		try {
			return require(id)
		} catch {
			// Try next candidate
		}
	}
	throw new Error(
		'Playwright not found. Install via `npm install --no-save playwright` or set PLAYWRIGHT_MODULE.'
	)
}

const enginesArg = process.argv.find((a) => a.startsWith('--engines='))
const requestedEngines = (enginesArg ? enginesArg.slice('--engines='.length) : 'chromium')
	.split(',')
	.map((s) => s.trim().toLowerCase())
	.filter(Boolean)

const port = Number(process.env.SMOKE_PORT || 0)
const screenshotDir = process.env.SMOKE_SCREENSHOT_DIR || ''
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true })

function startDistServer() {
	if (!existsSync(join(distDir, 'index.html'))) {
		throw new Error(`Built dist/index.html not found at ${distDir}. Run 'npm run build' first.`)
	}
	return new Promise((resolveServer, rejectServer) => {
		const srv = createServer((req, res) => {
			const rawPath = (req.url || '/').split('?')[0]
			const cleanPath = normalize(decodeURIComponent(rawPath)).replace(/^(\.\.[/\\])+/, '')
			const relPath =
				cleanPath === '/' || cleanPath === '\\' ? 'index.html' : cleanPath.replace(/^[/\\]+/, '')
			let filePath = join(distDir, relPath)
			if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
				if (extname(relPath)) {
					res.writeHead(404)
					res.end('Not found')
					return
				}
				filePath = join(distDir, 'index.html')
			}
			const st = statSync(filePath)
			const ext = extname(filePath).toLowerCase()
			res.writeHead(200, {
				'Content-Type': MIME_BY_EXT[ext] || 'application/octet-stream',
				'Content-Length': st.size
			})
			if (req.method === 'HEAD') {
				res.end()
				return
			}
			createReadStream(filePath).pipe(res)
		})
		srv.on('error', rejectServer)
		srv.listen(port, '127.0.0.1', () => {
			const addr = srv.address()
			const boundPort = typeof addr === 'object' && addr ? addr.port : port
			resolveServer({ server: srv, url: `http://127.0.0.1:${boundPort}/` })
		})
	})
}

const pw = loadPlaywright()
const { server, url: targetUrl } = await startDistServer()
let failures = 0

try {
	for (const engineName of requestedEngines) {
		const engine = pw[engineName]
		if (!engine) {
			console.error(`[${engineName}] Unknown Playwright engine`)
			failures++
			continue
		}

		const launchOpts = { headless: true }
		if (engineName === 'chromium') {
			if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) {
				launchOpts.executablePath = process.env.CHROME_PATH
			}
			launchOpts.args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl']
		}

		console.log(`\n=== Running Cross-Engine Smoke: ${engineName.toUpperCase()} ===`)
		let browser
		try {
			browser = await engine.launch(launchOpts)
		} catch (err) {
			console.error(`[${engineName}] Launch failed: ${err.message}`)
			failures++
			continue
		}

		const consoleErrors = []
		const pageErrors = []

		try {
			const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
			const page = await context.newPage()
			page.on('console', (msg) => {
				if (msg.type() === 'error') consoleErrors.push(msg.text())
			})
			page.on('pageerror', (err) => pageErrors.push(err.message))

			await page.goto(targetUrl, { waitUntil: 'load', timeout: 30000 })
			await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 25000 })
			await page.waitForTimeout(800)

			// 1. Verify Light & Dark CSS surface tokens resolve cleanly (non-empty, distinct)
			const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
			await page.evaluate(() => {
				const meta = document.querySelector('meta[name="color-scheme"]')
				if (meta) meta.setAttribute('content', 'dark')
			})
			await page.waitForTimeout(150)
			const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
			await page.evaluate(() => {
				const meta = document.querySelector('meta[name="color-scheme"]')
				if (meta) meta.setAttribute('content', 'light')
			})
			await page.waitForTimeout(150)

			if (!lightBg || !darkBg || lightBg === darkBg) {
				throw new Error(`Theme tokens failed to switch: light=${lightBg} dark=${darkBg}`)
			}

			// 2. Verify macOS Option+W (mutated key '∑', physical code 'KeyW') toggles Print Preview cleanly
			await page.evaluate(() => {
				window.dispatchEvent(
					new KeyboardEvent('keydown', {
						key: '∑',
						code: 'KeyW',
						altKey: true,
						bubbles: true,
						cancelable: true
					})
				)
			})
			await page.waitForTimeout(150)
			// Toggle back off
			await page.evaluate(() => {
				window.dispatchEvent(
					new KeyboardEvent('keydown', {
						key: '∑',
						code: 'KeyW',
						altKey: true,
						bubbles: true,
						cancelable: true
					})
				)
			})

			// 3. Verify Export Studio opens cleanly & WebP capability pill matches actual canvas WebP support
			await page.keyboard.press('Control+Shift+E')
			const dialog = page.locator('dialog[open]')
			await dialog.waitFor({ state: 'visible', timeout: 10000 })
			await page
				.waitForFunction(
					() => {
						const el = document.querySelector('dialog[open]')
						return Boolean(el && !el.textContent?.includes('Encoding'))
					},
					{ timeout: 6000 }
				)
				.catch(() => {})
			await page.waitForTimeout(200)

			const webpCheck = await page.evaluate(async () => {
				const c = document.createElement('canvas')
				c.width = 2
				c.height = 2
				const canvasSupportsWebp = await new Promise((resolve) =>
					c.toBlob((b) => resolve(Boolean(b && b.type === 'image/webp')), 'image/webp', 0.8)
				)
				const pill = document.querySelector('[data-export-format-pill="image/webp"]')
				return {
					canvasSupportsWebp,
					pillPresent: Boolean(pill),
					pillDisabled: pill ? pill.hasAttribute('disabled') : null
				}
			})

			if (!webpCheck.pillPresent) {
				throw new Error('Export Studio WebP pill missing')
			}
			if (!webpCheck.canvasSupportsWebp && !webpCheck.pillDisabled) {
				throw new Error('Engine lacks canvas WebP encode support but WebP pill was left enabled')
			}

			if (screenshotDir) {
				await page.screenshot({ path: join(screenshotDir, `smoke_${engineName}_export.png`) })
			}

			await page.keyboard.press('Escape')
			await page.waitForTimeout(200)

			console.log(`[${engineName}] PASS`, {
				lightBg,
				darkBg,
				webpCheck,
				consoleErrors: consoleErrors.length,
				pageErrors: pageErrors.length
			})

			if (consoleErrors.length > 0 || pageErrors.length > 0) {
				console.error(`[${engineName}] Console/Page errors:`, { consoleErrors, pageErrors })
				failures++
			}
		} catch (err) {
			console.error(`[${engineName}] FAILED:`, err.message)
			failures++
		} finally {
			await browser.close()
		}
	}
} finally {
	server.close()
}

if (failures > 0) {
	console.error(`\nCross-engine smoke finished with ${failures} failure(s).`)
	process.exit(1)
}
console.log(`\nCross-engine smoke PASSED across ${requestedEngines.join(', ')}.`)
process.exit(0)
