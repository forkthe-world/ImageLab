#!/usr/bin/env node
// ImageLab Atelier Icon Forge (Nano Banana 3 + OpenRouter)
// --------------------------------------------------------
// Generates pixel-crisp, alpha-transparent frosted-glass UI icons and squircle tiles.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import axios from 'axios'
import {
	decodePng,
	encodePng,
	resizeRgbaArea,
	sliceGridRgba,
	stripSolidBackgroundIfOpaque,
	trimAndSquareRgba
} from './png-utils.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REFS_DIR = path.resolve(__dirname, '..', 'references')
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..')

const MODEL_ID = 'google/gemini-nano-banana-3'
const EST_COST_BY_SIZE = {
	'0.5K': 0.0168,
	'1K': 0.0336,
	'2K': 0.0672
}

function printHelp() {
	console.log(`
ImageLab Icon Forge (Nano Banana 3 via OpenRouter)

Single icon:
  node .agent/skills/icon-forge/scripts/generate-icons.mjs \\
    --name layers --subject "three stacked floating translucent glass planes"

Batch sprite sheet (3x3 or 2x2):
  node .agent/skills/icon-forge/scripts/generate-icons.mjs \\
    --grid 3x3 --items "layers:three stacked planes|light:orb with rays|brush:angled paintbrush|..."

Options:
  --name <slug>            Output filename slug (single mode)
  --subject <text>         Visual description of the icon subject
  --grid <CxR>             Sprite sheet dimensions, e.g. 3x3 or 2x2
  --items <spec>           Pipe-separated "slug:subject|slug:subject" entries
  --manifest <path>        JSON array of { name, subject } items for batch mode
  --theme <mode>           universal (default) | dark | light
  --variant <kind>         glyph (default, transparent cutout) | tile (rounded squircle)
  --size <tier>            0.5K | 1K | 2K (auto: 0.5K single, 1K 2x2, 2K 3x3)
  --export-sizes <list>    Comma-separated square px sizes (default: 64,32)
  --out <dir>              Output directory (default: public/icons/generated)
  --effort <level>         none | minimal (default) | high
  --seed <int>             Optional deterministic seed
  --keep-raw               Also save uncropped raw PNG under <out>/raw/
  --no-refs                Skip attaching reference images from references/
  --dry-run                Print prompt, refs, and cost without calling OpenRouter
  -h, --help               Show this help
`)
}

function parseArgs(argv) {
	const args = {
		theme: 'universal',
		variant: 'glyph',
		exportSizes: [64, 32],
		out: 'public/icons/generated',
		effort: 'minimal',
		keepRaw: false,
		noRefs: false,
		dryRun: false
	}

	for (let i = 0; i < argv.length; i++) {
		const flag = argv[i]
		const next = () => argv[++i]
		if (flag === '-h' || flag === '--help') {
			printHelp()
			process.exit(0)
		} else if (flag === '--name') args.name = next()
		else if (flag === '--subject') args.subject = next()
		else if (flag === '--grid') args.grid = next()
		else if (flag === '--items') args.items = next()
		else if (flag === '--manifest') args.manifest = next()
		else if (flag === '--theme') args.theme = next()
		else if (flag === '--variant') args.variant = next()
		else if (flag === '--size') args.size = next()
		else if (flag === '--export-sizes') {
			args.exportSizes = next()
				.split(',')
				.map((s) => Math.max(8, Math.min(1024, Number.parseInt(s.trim(), 10))))
				.filter((n) => Number.isFinite(n))
		} else if (flag === '--out') args.out = next()
		else if (flag === '--effort') args.effort = next()
		else if (flag === '--seed') args.seed = Number.parseInt(next(), 10)
		else if (flag === '--keep-raw') args.keepRaw = true
		else if (flag === '--no-refs') args.noRefs = true
		else if (flag === '--dry-run') args.dryRun = true
		else throw new Error(`Unknown flag: ${flag}`)
	}
	return args
}

function resolveOpenRouterKey() {
	const fromEnv = (
		process.env.OPENROUTER_API_KEY ||
		process.env.PUBLIC_OPENROUTER_API_KEY ||
		''
	).trim()
	if (fromEnv) return fromEnv

	const envLocalPath = path.join(REPO_ROOT, '.env.local')
	if (fs.existsSync(envLocalPath)) {
		const raw = fs.readFileSync(envLocalPath, 'utf8')
		for (const line of raw.split(/\r?\n/)) {
			const m = /^\s*(?:PUBLIC_)?OPENROUTER_API_KEY\s*=\s*["']?([^"'\s#]+)["']?/.exec(line)
			if (m?.[1]) return m[1].trim()
		}
	}
	return ''
}

function selectReferences(theme, variant) {
	const files = ['monogram-glass-closeup.png']
	if (variant === 'tile') {
		files.push('tiles-squircle-2x2.jpg')
	} else if (theme === 'light') {
		files.push('sheet-light-3x3.jpg')
	} else {
		files.push('sheet-dark-3x3.jpg')
	}
	return files.map((f) => path.join(REFS_DIR, f)).filter((p) => fs.existsSync(p))
}

function fileToDataUrl(filePath) {
	const ext = path.extname(filePath).toLowerCase()
	const mime = ext === '.png' ? 'image/png' : 'image/jpeg'
	const b64 = fs.readFileSync(filePath).toString('base64')
	return `data:${mime};base64,${b64}`
}

function buildStyleHeader(theme, variant) {
	const palette =
		theme === 'light'
			? 'burnished copper (#c4681e) translucent acrylic paired with smoked espresso (#3d2e26) frosted glass and crisp light specular edges'
			: theme === 'dark'
				? 'burnished copper (#c4681e) translucent acrylic paired with warm frosted alabaster/ivory (#f5efe6) glass and crisp bright specular rim highlights'
				: 'burnished copper (#c4681e) translucent acrylic paired with warm frosted alabaster (#efe8de) glass and a subtle smoked espresso (#3d2e26) inner edge rim so it reads crisply on both warm ecru light and dark espresso UI surfaces'

	const containerRule =
		variant === 'tile'
			? 'Place each icon inside a rounded dark smoked-espresso glass squircle tile (#241c18) with a soft inner-lit edge bevel matching the tile reference, keeping the exterior outside the rounded tile cleanly transparent.'
			: 'Render ONLY the isolated glass object on a pure transparent background with zero card, zero border box, zero drop shadow spill, and zero text labels.'

	return [
		'Match the exact tactile frosted-acrylic studio icon aesthetic shown in the reference images:',
		`- Material: translucent satin-frosted acrylic glass with smooth inner refraction at overlapping parts and clean 1.5px beveled specular highlights.`,
		`- Color palette: ${palette}. Strictly NO purple, NO violet, NO neon blue.`,
		`- Geometry: orthographic front-facing flat/micro-depth icon silhouette engineered to stay legible at 20px-32px UI scale; avoid tiny clutter or thin hairlines.`,
		`- Container: ${containerRule}`
	].join('\n')
}

function buildSinglePrompt(subject, theme, variant) {
	return [
		buildStyleHeader(theme, variant),
		'',
		`Create ONE centered icon depicting: ${subject}.`,
		'Leave a balanced ~10% transparent margin around the icon silhouette so edges are never clipped.'
	].join('\n')
}

function buildGridPrompt(cols, rows, items, theme, variant) {
	const list = items
		.map((it, idx) => {
			const r = Math.floor(idx / cols) + 1
			const c = (idx % cols) + 1
			return `  Row ${r}, Col ${c} (${it.name}): ${it.subject}`
		})
		.join('\n')

	return [
		buildStyleHeader(theme, variant),
		'',
		`Create a clean, perfectly aligned ${cols}x${rows} icon sprite sheet grid on a uniform transparent background.`,
		'Do NOT draw gridlines, divider lines, labels, or numbers. Every icon must sit centered inside its equal-sized grid cell with generous transparent padding around each cell.',
		'Grid cells (left-to-right, top-to-bottom):',
		list
	].join('\n')
}

function parseDataUrlBytes(dataUrl) {
	const m = /^data:([^;,]+);base64,(.+)$/i.exec(dataUrl)
	if (!m) throw new Error('Expected base64 data URL image from OpenRouter')
	return Buffer.from(m[2], 'base64')
}

function exportIconBuffers(rgba, w, h, slug, outDir, exportSizes) {
	const primarySize = exportSizes[0]
	const trimmed = trimAndSquareRgba(rgba, w, h, 0.1)
	const written = []

	for (const px of exportSizes) {
		const resized = resizeRgbaArea(trimmed.rgba, trimmed.width, trimmed.height, px, px)
		const pngBytes = encodePng(px, px, resized)
		const fileName = px === primarySize ? `${slug}.png` : `${slug}@${px}.png`
		const outPath = path.join(outDir, fileName)
		fs.writeFileSync(outPath, pngBytes)
		written.push({ size: px, path: path.relative(REPO_ROOT, outPath).replace(/\\/g, '/') })
	}

	return written
}

async function main() {
	const args = parseArgs(process.argv.slice(2))

	let cols = 1
	let rows = 1
	let items = []

	if (args.grid) {
		const m = /^(\d+)x(\d+)$/i.exec(args.grid.trim())
		if (!m) throw new Error(`Invalid --grid "${args.grid}" (expected e.g. 3x3 or 2x2)`)
		cols = Number.parseInt(m[1], 10)
		rows = Number.parseInt(m[2], 10)

		if (args.manifest) {
			items = JSON.parse(fs.readFileSync(args.manifest, 'utf8'))
		} else if (args.items) {
			items = args.items
				.split('|')
				.map((entry) => entry.trim())
				.filter(Boolean)
				.map((entry) => {
					const idx = entry.indexOf(':')
					if (idx < 1) throw new Error(`Invalid item "${entry}" (expected slug:subject)`)
					return { name: entry.slice(0, idx).trim(), subject: entry.slice(idx + 1).trim() }
				})
		} else {
			throw new Error('Grid mode requires --items or --manifest')
		}
		if (items.length === 0 || items.length > cols * rows) {
			throw new Error(
				`Expected 1..${cols * rows} items for ${cols}x${rows} grid, got ${items.length}`
			)
		}
	} else {
		if (!args.name || !args.subject) {
			printHelp()
			throw new Error('Single mode requires --name <slug> and --subject "<description>"')
		}
		items = [{ name: args.name.trim(), subject: args.subject.trim() }]
	}

	const imageSize = args.size || (cols === 1 ? '0.5K' : cols * rows <= 4 ? '1K' : '2K')
	const refs = args.noRefs ? [] : selectReferences(args.theme, args.variant)
	const prompt =
		cols === 1 && rows === 1
			? buildSinglePrompt(items[0].subject, args.theme, args.variant)
			: buildGridPrompt(cols, rows, items, args.theme, args.variant)

	const outDir = path.resolve(REPO_ROOT, args.out)
	const estUsd = EST_COST_BY_SIZE[imageSize] ?? 0.0336

	if (args.dryRun) {
		console.log(
			JSON.stringify(
				{
					dryRun: true,
					model: MODEL_ID,
					imageConfig: { aspect_ratio: '1:1', image_size: imageSize, background: 'transparent' },
					reasoning: { effort: args.effort },
					theme: args.theme,
					variant: args.variant,
					grid: `${cols}x${rows}`,
					estimatedCostUsd: estUsd,
					costPerIconUsd: Number((estUsd / items.length).toFixed(4)),
					references: refs.map((r) => path.relative(REPO_ROOT, r).replace(/\\/g, '/')),
					outDir: path.relative(REPO_ROOT, outDir).replace(/\\/g, '/'),
					exportSizes: args.exportSizes,
					items,
					prompt
				},
				null,
				2
			)
		)
		return
	}

	const apiKey = resolveOpenRouterKey()
	if (!apiKey) {
		throw new Error(
			'Missing OPENROUTER_API_KEY (or PUBLIC_OPENROUTER_API_KEY) in environment or .env.local'
		)
	}

	const contentParts = refs.map((r) => ({
		type: 'image_url',
		image_url: { url: fileToDataUrl(r) }
	}))
	contentParts.push({ type: 'text', text: prompt })

	console.log(
		`[icon-forge] Generating ${items.length} icon(s) via ${MODEL_ID} (${imageSize}, ~$${estUsd.toFixed(4)})...`
	)

	const body = {
		model: MODEL_ID,
		modalities: ['image', 'text'],
		messages: [{ role: 'user', content: contentParts }],
		image_config: {
			aspect_ratio: '1:1',
			image_size: imageSize,
			background: 'transparent'
		},
		reasoning: { effort: args.effort }
	}
	if (Number.isFinite(args.seed)) body.seed = args.seed

	const res = await axios.post('https://openrouter.ai/api/v1/chat/completions', body, {
		headers: {
			Authorization: `Bearer ${apiKey}`,
			'Content-Type': 'application/json',
			'HTTP-Referer': 'https://imagelab.local',
			'X-Title': 'ImageLab Icon Forge'
		},
		timeout: 180000
	})

	const msg = res.data?.choices?.[0]?.message ?? {}
	const rawImages = msg.images ?? []
	const dataUrl = rawImages[0]?.image_url?.url ?? rawImages[0]?.url
	if (!dataUrl) {
		throw new Error('OpenRouter returned no image output')
	}

	const rawPng = parseDataUrlBytes(dataUrl)
	fs.mkdirSync(outDir, { recursive: true })
	if (args.keepRaw) {
		const rawDir = path.join(outDir, 'raw')
		fs.mkdirSync(rawDir, { recursive: true })
		const rawName = cols === 1 ? `${items[0].name}-raw.png` : `sheet-${cols}x${rows}-raw.png`
		fs.writeFileSync(path.join(rawDir, rawName), rawPng)
	}

	const decoded = decodePng(rawPng)
	const cleanRgba = stripSolidBackgroundIfOpaque(decoded.rgba, decoded.width, decoded.height)

	const manifestPath = path.join(outDir, 'icons-manifest.json')
	const manifest = fs.existsSync(manifestPath)
		? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
		: { model: MODEL_ID, icons: {} }

	if (cols === 1 && rows === 1) {
		const files = exportIconBuffers(
			cleanRgba,
			decoded.width,
			decoded.height,
			items[0].name,
			outDir,
			args.exportSizes
		)
		manifest.icons[items[0].name] = {
			subject: items[0].subject,
			theme: args.theme,
			variant: args.variant,
			files
		}
	} else {
		const cells = sliceGridRgba(cleanRgba, decoded.width, decoded.height, cols, rows, 4)
		for (let i = 0; i < items.length; i++) {
			const cell = cells[i]
			const item = items[i]
			const files = exportIconBuffers(
				cell.rgba,
				cell.width,
				cell.height,
				item.name,
				outDir,
				args.exportSizes
			)
			manifest.icons[item.name] = {
				subject: item.subject,
				theme: args.theme,
				variant: args.variant,
				files
			}
		}
	}

	manifest.updatedAt = new Date().toISOString()
	fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2))

	const usage = res.data?.usage ?? {}
	console.log(
		`[icon-forge] Wrote ${items.length} icon(s) to ${path.relative(REPO_ROOT, outDir)} (cost: ${
			typeof usage.cost === 'number' ? `$${usage.cost.toFixed(4)}` : `~$${estUsd.toFixed(4)}`
		})`
	)
}

main().catch((err) => {
	const msg = axios.isAxiosError(err)
		? `HTTP ${err.response?.status ?? 'ERR'}: ${JSON.stringify(err.response?.data ?? err.message)}`
		: err instanceof Error
			? err.message
			: String(err)
	console.error(`[icon-forge] Error: ${msg}`)
	process.exit(1)
})
