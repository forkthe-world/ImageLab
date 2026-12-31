// Build Windows 11 Fluent + Atelier Document File Icons (.imagelab & .psd)
// ------------------------------------------------------------------------
// Renders 1024x1024 transparent-alpha vector document icons via headless Edge/Chrome,
// premultiplied-area downscales to crisp multi-res frames (256..16), and writes
// src-tauri/icons/file-imagelab.{png,ico} and src-tauri/icons/file-psd.{png,ico}.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
	decodePng,
	encodePng,
	resizeRgbaArea
} from '../.agent/skills/icon-forge/scripts/png-utils.mjs'

const rootDir = resolve(import.meta.dirname, '..')
const iconsDir = join(rootDir, 'src-tauri', 'icons')
const ICO_SIZES = [256, 128, 64, 48, 32, 24, 16]

function findBrowserExecutable() {
	if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) {
		return process.env.CHROME_PATH
	}
	const candidates =
		process.platform === 'win32'
			? [
					'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
					'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
					'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
					'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
				]
			: process.platform === 'darwin'
				? [
						'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
						'/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
						'/Applications/Chromium.app/Contents/MacOS/Chromium'
					]
				: [
						'/usr/bin/google-chrome',
						'/usr/bin/google-chrome-stable',
						'/usr/bin/chromium',
						'/usr/bin/chromium-browser',
						'/snap/bin/chromium'
					]
	for (const p of candidates) {
		if (existsSync(p)) return p
	}
	throw new Error(
		`No Chromium/Chrome/Edge executable found on ${process.platform}. Set CHROME_PATH to rasterize file icons.`
	)
}

function packIcoFromPngBuffers(frames) {
	// Windows ICONDIR (6 bytes) + N * ICONDIRENTRY (16 bytes each) + embedded PNG payloads
	const count = frames.length
	const headerSize = 6 + count * 16
	let offset = headerSize
	const entries = []

	for (const { size, png } of frames) {
		const entry = Buffer.alloc(16)
		entry[0] = size >= 256 ? 0 : size
		entry[1] = size >= 256 ? 0 : size
		entry[2] = 0 // color palette count
		entry[3] = 0 // reserved
		entry.writeUInt16LE(1, 4) // color planes
		entry.writeUInt16LE(32, 6) // bits per pixel
		entry.writeUInt32LE(png.length, 8)
		entry.writeUInt32LE(offset, 12)
		entries.push(entry)
		offset += png.length
	}

	const header = Buffer.alloc(6)
	header.writeUInt16LE(0, 0) // reserved
	header.writeUInt16LE(1, 2) // type 1 = ICO
	header.writeUInt16LE(count, 4)

	return Buffer.concat([header, ...entries, ...frames.map((f) => f.png)])
}

function buildDocumentSheetSvg({
	bgHex,
	badgeText,
	badgeBgTop,
	badgeBgBot,
	badgeStroke,
	badgeTextColor,
	emblemSvg
}) {
	return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: 1024px;
    height: 1024px;
    background: ${bgHex};
    overflow: hidden;
  }
  svg {
    display: block;
    width: 1024px;
    height: 1024px;
  }
</style>
</head>
<body>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="1024" height="1024">
  <defs>
    <!-- Windows 11 Papier Écru document sheet gradient -->
    <linearGradient id="sheetFill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fdfbf8" />
      <stop offset="68%" stop-color="#f7f2ea" />
      <stop offset="100%" stop-color="#ede5d9" />
    </linearGradient>

    <linearGradient id="sheetStroke" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#d8cfc3" />
      <stop offset="100%" stop-color="#b7aa9b" />
    </linearGradient>

    <linearGradient id="badgeGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${badgeBgTop}" />
      <stop offset="100%" stop-color="${badgeBgBot}" />
    </linearGradient>

    <!-- Frosted Burnished Copper acrylic glass -->
    <linearGradient id="copperGlass" x1="0" y1="0" x2="0.85" y2="1">
      <stop offset="0%" stop-color="#e58639" stop-opacity="0.96" />
      <stop offset="55%" stop-color="#c96b1f" stop-opacity="0.95" />
      <stop offset="100%" stop-color="#a54f0f" stop-opacity="0.97" />
    </linearGradient>

    <linearGradient id="copperRim" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffd5b0" stop-opacity="0.92" />
      <stop offset="50%" stop-color="#f0a260" stop-opacity="0.55" />
      <stop offset="100%" stop-color="#8c410a" stop-opacity="0.7" />
    </linearGradient>

    <!-- Smoked Espresso frosted acrylic glass (high contrast on light Papier Écru) -->
    <linearGradient id="smokedGlass" x1="0.1" y1="0" x2="0.9" y2="1">
      <stop offset="0%" stop-color="#58473c" stop-opacity="0.84" />
      <stop offset="55%" stop-color="#382c24" stop-opacity="0.88" />
      <stop offset="100%" stop-color="#221914" stop-opacity="0.92" />
    </linearGradient>

    <linearGradient id="smokedRim" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f5ede4" stop-opacity="0.82" />
      <stop offset="55%" stop-color="#b6a494" stop-opacity="0.45" />
      <stop offset="100%" stop-color="#19120e" stop-opacity="0.7" />
    </linearGradient>

    <!-- Warm refraction glow where copper & smoked glass overlap -->
    <linearGradient id="overlapGlow" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f4a460" stop-opacity="0.55" />
      <stop offset="100%" stop-color="#c4681e" stop-opacity="0.28" />
    </linearGradient>

    <!-- Soft ambient shadows -->
    <filter id="sheetShadow" x="-12%" y="-8%" width="124%" height="122%">
      <feDropShadow dx="0" dy="5" stdDeviation="5.5" flood-color="#1d140e" flood-opacity="0.16" />
      <feDropShadow dx="0" dy="1.5" stdDeviation="1.5" flood-color="#1d140e" flood-opacity="0.10" />
    </filter>

    <filter id="glyphShadow" x="-20%" y="-20%" width="140%" height="145%">
      <feDropShadow dx="0" dy="3.5" stdDeviation="3.8" flood-color="#261910" flood-opacity="0.22" />
    </filter>

    <filter id="badgeShadow" x="-15%" y="-20%" width="130%" height="150%">
      <feDropShadow dx="0" dy="2" stdDeviation="2.2" flood-color="#1e140e" flood-opacity="0.22" />
    </filter>
  </defs>

  <!-- Windows 11 Fluent Rounded Document Page (matches native .png proportions 188x228) -->
  <g filter="url(#sheetShadow)">
    <rect x="34" y="13" width="188" height="226" rx="24" fill="url(#sheetFill)" stroke="url(#sheetStroke)" stroke-width="2.4" />
    <!-- Crisp inner paper top rim -->
    <rect x="36.4" y="15.4" width="183.2" height="221.2" rx="21.6" fill="none" stroke="#ffffff" stroke-opacity="0.82" stroke-width="1.4" />
  </g>

  <!-- Centered Atelier Frosted-Glass Emblem -->
  <g filter="url(#glyphShadow)">
    ${emblemSvg}
  </g>

  <!-- Modern Satin Format Pill Badge (high-contrast legible down to 32px) -->
  <g filter="url(#badgeShadow)">
    <rect x="66" y="182" width="124" height="36" rx="10" fill="url(#badgeGrad)" stroke="${badgeStroke}" stroke-width="1.5" />
    <rect x="67.5" y="183.5" width="121" height="33" rx="8.5" fill="none" stroke="#ffffff" stroke-opacity="0.18" stroke-width="1" />
    <text
      x="128"
      y="207.5"
      text-anchor="middle"
      font-family="Segoe UI, system-ui, -apple-system, sans-serif"
      font-size="21.5"
      font-weight="700"
      letter-spacing="2.4"
      fill="${badgeTextColor}"
    >${badgeText}</text>
  </g>
</svg>
</body>
</html>`
}

// .imagelab Emblem: Iconic overlapping satin-frosted Burnished Copper 'I' + Smoked Espresso Glass 'L'
const IMAGELAB_EMBLEM = `
  <!-- Copper vertical 'I' frosted acrylic bar (back-left) -->
  <rect x="76" y="42" width="38" height="96" rx="9" fill="url(#copperGlass)" stroke="url(#copperRim)" stroke-width="2" />

  <!-- Smoked frosted glass 'L' horizontal foot -->
  <rect x="101" y="122" width="78" height="33" rx="9" fill="url(#smokedGlass)" stroke="url(#smokedRim)" stroke-width="1.8" />

  <!-- Smoked frosted glass 'L' vertical stem with curved bottom-right inner radius -->
  <path
    d="M110 58 H133 A9 9 0 0 1 142 67 V131 A24 24 0 0 1 118 155 H110 A9 9 0 0 1 101 146 V67 A9 9 0 0 1 110 58 Z"
    fill="url(#smokedGlass)"
    stroke="url(#smokedRim)"
    stroke-width="2"
  />
  <!-- Warm translucent copper refraction zone where 'I' overlaps 'L' -->
  <rect x="101" y="58" width="13" height="80" rx="4" fill="url(#overlapGlow)" />
`

// .psd Emblem: Overlapping frosted-glass layered image planes (Fluent .png visual language in Atelier Copper + Espresso)
const PSD_EMBLEM = `
  <!-- Back-left Burnished Copper translucent layer plane -->
  <rect x="68" y="44" width="84" height="84" rx="16" fill="url(#copperGlass)" stroke="url(#copperRim)" stroke-width="2" />

  <!-- Front-right Smoked Espresso frosted glass image layer -->
  <rect x="102" y="66" width="86" height="86" rx="16" fill="url(#smokedGlass)" stroke="url(#smokedRim)" stroke-width="2" />

  <!-- Warm frosted copper overlap refraction zone -->
  <path
    d="M118 66 H152 V112 A16 16 0 0 1 136 128 H102 V82 A16 16 0 0 1 118 66 Z"
    fill="url(#overlapGlow)"
  />

  <!-- Soft Fluent mountain + copper sun inside front frosted glass layer -->
  <clipPath id="psdFrontClip">
    <rect x="103.5" y="67.5" width="83" height="83" rx="14.5" />
  </clipPath>
  <g clip-path="url(#psdFrontClip)">
    <!-- Back copper ridge (soft rounded crest) -->
    <path d="M134 154 L162 119 Q168 112 174 119 L196 146 V154 Z" fill="#d47324" fill-opacity="0.62" />
    <!-- Front warm frosted ivory peak (soft rounded crest) -->
    <path d="M96 154 L131 111 Q137 104 143 111 L179 154 Z" fill="#f7f0e7" fill-opacity="0.90" />
    <!-- Warm copper sun dot -->
    <circle cx="163" cy="91" r="8.2" fill="#f4a460" />
  </g>
`

const SPECS = [
	{
		name: 'file-imagelab',
		config: {
			badgeText: 'ILAB',
			badgeBgTop: '#d47324',
			badgeBgBot: '#b35610',
			badgeStroke: '#9c480b',
			badgeTextColor: '#fffaf5',
			emblemSvg: IMAGELAB_EMBLEM
		}
	},
	{
		name: 'file-psd',
		config: {
			badgeText: 'PSD',
			badgeBgTop: '#332720',
			badgeBgBot: '#1f1713',
			badgeStroke: '#c4681e',
			badgeTextColor: '#f7efe6',
			emblemSvg: PSD_EMBLEM
		}
	}
]

function renderScreenshot(browser, htmlContent, htmlPath, pngPath, profileDir) {
	writeFileSync(htmlPath, htmlContent, 'utf8')
	const url = pathToFileURL(htmlPath).href
	const argList = [
		'--headless=new',
		'--no-first-run',
		'--no-default-browser-check',
		'--hide-scrollbars',
		'--force-device-scale-factor=1',
		`--user-data-dir=${profileDir}`,
		'--window-size=1024,1024',
		`--screenshot=${pngPath}`,
		url
	]
	const res = spawnSync(browser, argList, {
		stdio: 'pipe',
		encoding: 'utf8',
		timeout: 30000
	})
	if (!existsSync(pngPath)) {
		throw new Error(
			`Headless rasterization failed (${pngPath}, status=${res.status}): ${res.stderr || res.stdout || 'no output'}`
		)
	}
	return decodePng(readFileSync(pngPath))
}

function recoverExactAlpha(onBlack, onWhite) {
	const { width, height } = onBlack
	const out = new Uint8Array(width * height * 4)
	for (let i = 0; i < width * height; i++) {
		const p = i * 4
		const br = onBlack.rgba[p] / 255
		const bg = onBlack.rgba[p + 1] / 255
		const bb = onBlack.rgba[p + 2] / 255
		const wr = onWhite.rgba[p] / 255
		const wg = onWhite.rgba[p + 1] / 255
		const wb = onWhite.rgba[p + 2] / 255
		const alpha = Math.max(0, Math.min(1, 1 - (wr - br + (wg - bg) + (wb - bb)) / 3))
		if (alpha <= 0.002) {
			out[p] = 0
			out[p + 1] = 0
			out[p + 2] = 0
			out[p + 3] = 0
		} else {
			out[p] = Math.round(Math.max(0, Math.min(1, br / alpha)) * 255)
			out[p + 1] = Math.round(Math.max(0, Math.min(1, bg / alpha)) * 255)
			out[p + 2] = Math.round(Math.max(0, Math.min(1, bb / alpha)) * 255)
			out[p + 3] = Math.round(alpha * 255)
		}
	}
	return { width, height, rgba: out }
}

const browser = findBrowserExecutable()
const workDir = mkdtempSync(join(tmpdir(), 'imagelab-file-icons-'))
mkdirSync(iconsDir, { recursive: true })

try {
	for (const spec of SPECS) {
		const onBlack = renderScreenshot(
			browser,
			buildDocumentSheetSvg({ ...spec.config, bgHex: '#000000' }),
			join(workDir, `${spec.name}-b.html`),
			join(workDir, `${spec.name}-b.png`),
			join(workDir, `prof-${spec.name}-b`)
		)
		const onWhite = renderScreenshot(
			browser,
			buildDocumentSheetSvg({ ...spec.config, bgHex: '#ffffff' }),
			join(workDir, `${spec.name}-w.html`),
			join(workDir, `${spec.name}-w.png`),
			join(workDir, `prof-${spec.name}-w`)
		)
		const hiRes = recoverExactAlpha(onBlack, onWhite)
		const frames = ICO_SIZES.map((size) => {
			const scaled = resizeRgbaArea(hiRes.rgba, hiRes.width, hiRes.height, size, size)
			return { size, png: Buffer.from(encodePng(size, size, scaled)) }
		})

		const png256 = frames.find((f) => f.size === 256).png
		const icoBuf = packIcoFromPngBuffers(frames)

		const pngOut = join(iconsDir, `${spec.name}.png`)
		const icoOut = join(iconsDir, `${spec.name}.ico`)
		writeFileSync(pngOut, png256)
		writeFileSync(icoOut, icoBuf)
		console.log(
			`Built ${spec.name}.png (${png256.length} B) & ${spec.name}.ico (${icoBuf.length} B, ${ICO_SIZES.join('/')}px)`
		)
	}
} finally {
	try {
		rmSync(workDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 })
	} catch {
		// Ignore Windows temp profile handle delay
	}
}
