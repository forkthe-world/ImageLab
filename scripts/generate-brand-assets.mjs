// Generate Atelier Brand & Social Preview Assets
// ----------------------------------------------
// Description: Renders ImageLab's Light & Dark GitHub README hero banners, Web OpenGraph cover
// (1200x630), and GitHub Social Preview (1280x640) using ImageLab's local Atelier fonts and mark.
// Usage: node scripts/generate-brand-assets.mjs

import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = resolve(__dirname, '..')
const PUBLIC_DIR = resolve(ROOT_DIR, 'public')
const ASSETS_DIR = resolve(ROOT_DIR, 'docs', 'assets')

const require = createRequire(import.meta.url)

function loadPlaywright() {
	const candidates = [process.env.PLAYWRIGHT_MODULE_PATH, 'playwright', 'playwright-core'].filter(
		Boolean
	)
	for (const mod of candidates) {
		try {
			return require(mod)
		} catch {
			// Try next candidate
		}
	}
	throw new Error(
		'Playwright not found. Install playwright-core or set PLAYWRIGHT_MODULE_PATH to generate PNGs.'
	)
}

function findChromeExecutable() {
	const candidates = [
		process.env.CHROME_PATH,
		'C:/Program Files/Google/Chrome/Application/chrome.exe',
		'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
		'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
		'/usr/bin/google-chrome',
		'/usr/bin/chromium',
		'/usr/bin/chromium-browser'
	].filter(Boolean)
	return candidates.find((p) => existsSync(p))
}

function fontDataUrl(fileName) {
	const buf = readFileSync(resolve(PUBLIC_DIR, 'fonts', fileName))
	return `data:font/woff;base64,${buf.toString('base64')}`
}

function pngDataUrl(relPath) {
	const buf = readFileSync(resolve(PUBLIC_DIR, relPath))
	return `data:image/png;base64,${buf.toString('base64')}`
}

const FONT_CSS = `
@font-face {
	font-family: 'DM Serif Display';
	font-style: normal;
	font-weight: 400;
	src: url('${fontDataUrl('dm-serif-display-latin-400-normal.woff')}') format('woff');
}
@font-face {
	font-family: 'Libre Baskerville';
	font-style: italic;
	font-weight: 400;
	src: url('${fontDataUrl('libre-baskerville-latin-400-italic.woff')}') format('woff');
}
@font-face {
	font-family: 'Libre Baskerville';
	font-style: normal;
	font-weight: 400;
	src: url('${fontDataUrl('libre-baskerville-latin-400-normal.woff')}') format('woff');
}
@font-face {
	font-family: 'Source Code Pro';
	font-style: normal;
	font-weight: 400;
	src: url('${fontDataUrl('source-code-pro-latin-400-normal.woff')}') format('woff');
}
@font-face {
	font-family: 'Source Code Pro';
	font-style: normal;
	font-weight: 700;
	src: url('${fontDataUrl('source-code-pro-latin-700-normal.woff')}') format('woff');
}
`

const LOGO_DATA_URL = pngDataUrl('icons/logo-app.png')
const APP_VERSION = JSON.parse(readFileSync(resolve(ROOT_DIR, 'package.json'), 'utf8')).version
const VERSION_BADGE = APP_VERSION.includes('-alpha')
	? `Alpha v${APP_VERSION}`
	: APP_VERSION.includes('-beta')
		? `Beta v${APP_VERSION}`
		: `v${APP_VERSION}`

function forkGlobeSvg(ink, accent, bg) {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 32 32" fill="none">
		<circle cx="16" cy="16" r="12.25" stroke="${ink}" stroke-width="1.65" />
		<ellipse cx="16" cy="16" rx="12.25" ry="4.8" stroke="${ink}" stroke-width="1.15" stroke-opacity="0.22" />
		<path d="M12 22.5V9.5" stroke="${ink}" stroke-width="2.1" stroke-linecap="round" />
		<path d="M12 18.5C12 15 20.5 15.5 20.5 11.5V9.5" stroke="${accent}" stroke-width="2.1" stroke-linecap="round" />
		<circle cx="12" cy="22.5" r="2.2" fill="${bg}" stroke="${ink}" stroke-width="1.8" />
		<circle cx="12" cy="9.5" r="2.2" fill="${ink}" />
		<circle cx="20.5" cy="9.5" r="2.5" fill="${accent}" />
	</svg>`
}

function getPalette(mode) {
	if (mode === 'dark') {
		return {
			bg: '#130f0c',
			card: '#1b1511',
			frame: '#342820',
			ink: '#f0e7de',
			muted: '#a8988a',
			faint: '#7c6d61',
			accent: '#c4681e',
			accentInk: '#e58e45',
			glow: 'rgba(196, 104, 30, 0.08)'
		}
	}
	return {
		bg: '#f6f3ec',
		card: '#fbf9f5',
		frame: '#dad1c5',
		ink: '#221b16',
		muted: '#5e5248',
		faint: '#887b6f',
		accent: '#c4681e',
		accentInk: '#9a4c11',
		glow: 'rgba(196, 104, 30, 0.065)'
	}
}

function buildHeroBannerHtml(mode) {
	const p = getPalette(mode)
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
${FONT_CSS}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
	width: 1280px;
	height: 416px;
	background: ${p.bg};
	color: ${p.ink};
	font-family: 'Libre Baskerville', Georgia, serif;
	-webkit-font-smoothing: antialiased;
	overflow: hidden;
	position: relative;
}
.outer {
	position: absolute;
	inset: 24px;
	border: 1.5px solid ${p.frame};
	border-radius: 10px;
	background:
		radial-gradient(ellipse 600px 320px at 88% 12%, ${p.glow}, transparent 72%),
		${p.bg};
	padding: 36px 46px 28px;
	display: flex;
	flex-direction: column;
	justify-content: space-between;
}
.grid {
	display: grid;
	grid-template-columns: 1fr 436px;
	gap: 38px;
	align-items: center;
}
.brand-row {
	display: flex;
	align-items: center;
	gap: 16px;
}
.app-mark {
	width: 54px;
	height: 54px;
	border-radius: 13px;
	box-shadow: 0 4px 14px rgba(0, 0, 0, ${mode === 'dark' ? '0.45' : '0.12'});
}
.eyebrow {
	font-family: 'Source Code Pro', monospace;
	font-size: 13px;
	font-weight: 700;
	letter-spacing: 0.2em;
	text-transform: uppercase;
	color: ${p.accentInk};
}
.eyebrow-sub {
	font-family: 'Source Code Pro', monospace;
	font-size: 11.5px;
	color: ${p.faint};
	margin-top: 3px;
	letter-spacing: 0.04em;
}
h1 {
	font-family: 'DM Serif Display', Georgia, serif;
	font-size: 74px;
	font-weight: 400;
	line-height: 1.02;
	letter-spacing: -0.015em;
	margin-top: 16px;
	color: ${p.ink};
}
.epigraph {
	margin-top: 16px;
	padding-left: 18px;
	border-left: 3px solid ${p.accent};
	font-family: 'Libre Baskerville', Georgia, serif;
	font-style: italic;
	font-size: 17.5px;
	line-height: 1.56;
	color: ${p.muted};
	max-width: 630px;
}
.spec-card {
	background: ${p.card};
	border: 1px solid ${p.frame};
	border-radius: 8px;
	padding: 16px 20px;
}
.spec-row {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 14px;
	padding: 8px 0;
	border-bottom: 1px solid ${p.frame};
	font-family: 'Source Code Pro', monospace;
}
.spec-row:first-child { padding-top: 2px; }
.spec-row:last-child { border-bottom: none; padding-bottom: 2px; }
.spec-k {
	font-size: 10.5px;
	font-weight: 700;
	letter-spacing: 0.1em;
	text-transform: uppercase;
	color: ${p.accentInk};
	white-space: nowrap;
}
.spec-v {
	font-size: 11.5px;
	color: ${p.ink};
	text-align: right;
	white-space: nowrap;
}
.footer {
	display: flex;
	align-items: center;
	justify-content: space-between;
	border-top: 1px solid ${p.frame};
	padding-top: 16px;
	font-family: 'Source Code Pro', monospace;
	font-size: 13px;
	color: ${p.muted};
}
.footer-left {
	display: flex;
	align-items: center;
	gap: 9px;
	font-weight: 700;
	color: ${p.ink};
}
.footer-right {
	letter-spacing: 0.02em;
}
</style>
</head>
<body>
	<div class="outer">
		<div class="grid">
			<div>
				<div class="brand-row">
					<img class="app-mark" src="${LOGO_DATA_URL}" alt="" />
					<div>
						<div class="eyebrow">Open Labs · forkthe.world</div>
						<div class="eyebrow-sub">${VERSION_BADGE} · Local-First Creative Studio</div>
					</div>
				</div>
				<h1>ImageLab</h1>
				<p class="epigraph">
					Raster, vector, painting, print, and real-time 3D light in one open studio — built to stay local, malleable, and free forever.
				</p>
			</div>
			<div class="spec-card">
				<div class="spec-row"><span class="spec-k">01 · GPU</span><span class="spec-v">WebGL2 · 35 Blends · 45 Filters</span></div>
				<div class="spec-row"><span class="spec-k">02 · Craft</span><span class="spec-v">31 Tools · 27 Brushes · Vector · Print</span></div>
				<div class="spec-row"><span class="spec-k">03 · Light</span><span class="spec-v">Cook-Torrance GGX 3D Relighting</span></div>
				<div class="spec-row"><span class="spec-k">04 · Local</span><span class="spec-v">Zero Accounts · Optional BYOK AI</span></div>
				<div class="spec-row"><span class="spec-k">05 · Open</span><span class="spec-v">MIT-0 · Web & Tauri 2 · 9 Languages</span></div>
			</div>
		</div>
		<div class="footer">
			<div class="footer-left">
				${forkGlobeSvg(p.ink, p.accent, p.bg)}
				<span>forkthe.world</span>
			</div>
			<div class="footer-right">Zero paywalls · Zero telemetry · Built for Windows, macOS, Linux &amp; Web</div>
		</div>
	</div>
</body>
</html>`
}

function buildSocialCardHtml(width, height) {
	const p = getPalette('light')
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
${FONT_CSS}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
	width: ${width}px;
	height: ${height}px;
	background: ${p.bg};
	color: ${p.ink};
	font-family: 'Libre Baskerville', Georgia, serif;
	-webkit-font-smoothing: antialiased;
	overflow: hidden;
	position: relative;
}
.outer {
	position: absolute;
	inset: 42px;
	border: 2px solid ${p.frame};
	border-radius: 10px;
	background:
		radial-gradient(ellipse 640px 380px at 90% 10%, ${p.glow}, transparent 70%),
		${p.bg};
	padding: 50px 58px 40px;
	display: flex;
	flex-direction: column;
	justify-content: space-between;
}
.top-lockup {
	display: flex;
	align-items: center;
	gap: 20px;
}
.app-mark {
	width: 68px;
	height: 68px;
	border-radius: 16px;
	box-shadow: 0 6px 18px rgba(0, 0, 0, 0.14);
}
.eyebrow {
	font-family: 'Source Code Pro', monospace;
	font-size: 16px;
	font-weight: 700;
	letter-spacing: 0.22em;
	text-transform: uppercase;
	color: ${p.accentInk};
}
.sub-meta {
	font-family: 'Source Code Pro', monospace;
	font-size: 14px;
	color: ${p.faint};
	margin-top: 5px;
}
h1 {
	font-family: 'DM Serif Display', Georgia, serif;
	font-size: 92px;
	font-weight: 400;
	line-height: 1.02;
	letter-spacing: -0.02em;
	color: ${p.ink};
	margin-top: 26px;
}
.epigraph {
	margin-top: 26px;
	padding-left: 24px;
	border-left: 4px solid ${p.accent};
	font-family: 'Libre Baskerville', Georgia, serif;
	font-style: italic;
	font-size: 24px;
	line-height: 1.5;
	color: ${p.ink};
	max-width: 920px;
}
.footer {
	display: flex;
	align-items: center;
	justify-content: space-between;
	border-top: 1.5px solid ${p.frame};
	padding-top: 24px;
	font-family: 'Source Code Pro', monospace;
	font-size: 18px;
	color: ${p.muted};
}
.footer-left {
	display: flex;
	align-items: center;
	gap: 11px;
	font-weight: 700;
	color: ${p.ink};
}
</style>
</head>
<body>
	<div class="outer">
		<div>
			<div class="top-lockup">
				<img class="app-mark" src="${LOGO_DATA_URL}" alt="" />
				<div>
					<div class="eyebrow">Open Labs · forkthe.world</div>
					<div class="sub-meta">WebGL2 · Vector · GPU Painting · Print · Tauri 2</div>
				</div>
			</div>
			<h1>ImageLab</h1>
			<p class="epigraph">
				An open creative studio for raster, vector, painting, print, and real-time 3D light — local-first, zero accounts, MIT-0 forever.
			</p>
		</div>
		<div class="footer">
			<div class="footer-left">
				${forkGlobeSvg(p.ink, p.accent, p.bg)}
				<span>forkthe.world</span>
			</div>
			<div>MIT-0 · Zero Paywalls · 9 Languages</div>
		</div>
	</div>
</body>
</html>`
}

async function main() {
	mkdirSync(ASSETS_DIR, { recursive: true })
	const { chromium } = loadPlaywright()
	const executablePath = findChromeExecutable()
	const browser = await chromium.launch({
		...(executablePath ? { executablePath } : {}),
		headless: true
	})

	try {
		const jobs = [
			{
				name: 'docs/assets/hero-banner-light.png',
				path: resolve(ASSETS_DIR, 'hero-banner-light.png'),
				width: 1280,
				height: 416,
				scale: 2,
				html: buildHeroBannerHtml('light')
			},
			{
				name: 'docs/assets/hero-banner-dark.png',
				path: resolve(ASSETS_DIR, 'hero-banner-dark.png'),
				width: 1280,
				height: 416,
				scale: 2,
				html: buildHeroBannerHtml('dark')
			},
			{
				name: 'public/og-cover.png',
				path: resolve(PUBLIC_DIR, 'og-cover.png'),
				width: 1200,
				height: 630,
				scale: 1,
				html: buildSocialCardHtml(1200, 630)
			},
			{
				name: 'docs/assets/github-social-preview.png',
				path: resolve(ASSETS_DIR, 'github-social-preview.png'),
				width: 1280,
				height: 640,
				scale: 1,
				html: buildSocialCardHtml(1280, 640)
			}
		]

		for (const job of jobs) {
			const page = await browser.newPage({
				viewport: { width: job.width, height: job.height },
				deviceScaleFactor: job.scale
			})
			await page.setContent(job.html, { waitUntil: 'load' })
			await page.evaluate(() => document.fonts.ready)
			await page.screenshot({ path: job.path, type: 'png' })
			await page.close()
			console.log(`Generated ${job.name} (${job.width * job.scale}x${job.height * job.scale})`)
		}
	} finally {
		await browser.close()
	}
}

main().catch((err) => {
	console.error(err)
	process.exit(1)
})
