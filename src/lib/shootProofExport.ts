// Batch Picks & Self-Contained Offline HTML Client Proof Sheet Exporter
// ---------------------------------------------------------------------
// Description: Packages graded Shoot frames into either a flat deliverables ZIP or a
// self-contained offline Atelier HTML proof gallery + images ZIP (zero external CDN requests).

import { strToU8, zipSync } from 'fflate'
import type { ShootFlag, ShootRating } from './shootLibrary'

export interface ProofExportItem {
	fileName: string
	title: string
	rating: ShootRating
	flag: ShootFlag
	imageBytes: Uint8Array
	width?: number
	height?: number
}

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;')
}

function sanitizeZipFileName(name: string, index: number): string {
	const cleaned = name
		.trim()
		.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
		.replace(/\s+/g, '_')
	return cleaned || `shot_${String(index + 1).padStart(3, '0')}.jpg`
}

export function buildClientProofHtml(opts: {
	sessionTitle: string
	exportedAtIso: string
	items: ReadonlyArray<Omit<ProofExportItem, 'imageBytes'> & { relPath: string }>
}): string {
	const title = escapeHtml(opts.sessionTitle || 'Shoot Session Proof Sheet')
	const dateLabel = escapeHtml(opts.exportedAtIso.slice(0, 16).replace('T', ' '))
	const pickCount = opts.items.filter((i) => i.flag === 'pick').length

	const cardsHtml = opts.items
		.map((item, idx) => {
			const stars = '★'.repeat(item.rating) + '☆'.repeat(Math.max(0, 5 - item.rating))
			const badge =
				item.flag === 'pick'
					? '<span class="badge pick">PICK</span>'
					: item.flag === 'reject'
						? '<span class="badge rej">REJECT</span>'
						: ''
			const dims =
				item.width && item.height ? `<span class="dims">${item.width}×${item.height}</span>` : ''
			return `<article class="card" data-flag="${escapeHtml(item.flag)}" data-rating="${item.rating}">
	<a class="thumb" href="${escapeHtml(item.relPath)}" target="_blank" rel="noopener">
		<img src="${escapeHtml(item.relPath)}" alt="${escapeHtml(item.title)}" loading="lazy" />
		<span class="index">#${idx + 1}</span>
		${badge}
	</a>
	<footer class="meta">
		<div class="name" title="${escapeHtml(item.fileName)}">${escapeHtml(item.title)}</div>
		<div class="sub"><span class="stars" aria-label="${item.rating} stars">${stars}</span>${dims}</div>
	</footer>
</article>`
		})
		.join('\n')

	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title} — Proof Sheet</title>
<style>
:root {
	--bg: #17120f;
	--panel: #201815;
	--card: #261d18;
	--border: #3a2d24;
	--ink: #f0e7de;
	--muted: #a8988a;
	--accent: #c4681e;
}
* { box-sizing: border-box; }
body {
	margin: 0;
	background: var(--bg);
	color: var(--ink);
	font: 13px/1.45 system-ui, -apple-system, 'Segoe UI', sans-serif;
}
header {
	position: sticky;
	top: 0;
	z-index: 10;
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	padding: 14px 22px;
	background: rgba(23, 18, 15, 0.92);
	backdrop-filter: blur(8px);
	border-bottom: 1px solid var(--border);
}
h1 { margin: 0; font-size: 16px; font-weight: 600; letter-spacing: 0.01em; }
.summary { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.filters { display: flex; gap: 6px; }
.filters button {
	background: var(--panel);
	color: var(--ink);
	border: 1px solid var(--border);
	border-radius: 5px;
	padding: 5px 10px;
	font-size: 11.5px;
	cursor: pointer;
}
.filters button[aria-pressed="true"] {
	background: var(--accent);
	border-color: var(--accent);
	color: #fff;
}
main {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
	gap: 16px;
	padding: 22px;
}
.card {
	background: var(--card);
	border: 1px solid var(--border);
	border-radius: 8px;
	overflow: hidden;
	display: flex;
	flex-direction: column;
}
.card[hidden] { display: none; }
.thumb {
	position: relative;
	display: flex;
	align-items: center;
	justify-content: center;
	aspect-ratio: 4 / 3;
	background: #120e0b;
	overflow: hidden;
}
.thumb img {
	max-width: 100%;
	max-height: 100%;
	object-fit: contain;
}
.index {
	position: absolute;
	top: 8px;
	left: 8px;
	padding: 2px 6px;
	border-radius: 4px;
	background: rgba(19, 15, 12, 0.82);
	color: var(--muted);
	font-size: 10.5px;
	font-variant-numeric: tabular-nums;
}
.badge {
	position: absolute;
	top: 8px;
	right: 8px;
	padding: 2px 6px;
	border-radius: 4px;
	font-size: 10px;
	font-weight: 700;
	letter-spacing: 0.04em;
}
.badge.pick { background: var(--accent); color: #fff; }
.badge.rej { background: #7a241b; color: #ffd7d1; }
.meta { padding: 10px 12px; border-top: 1px solid var(--border); }
.name {
	font-weight: 600;
	font-size: 12px;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
.sub {
	margin-top: 4px;
	display: flex;
	align-items: center;
	justify-content: space-between;
	font-size: 11px;
	color: var(--muted);
}
.stars { color: var(--accent); letter-spacing: 1px; }
</style>
</head>
<body>
<header>
	<div>
		<h1>${title}</h1>
		<div class="summary">${opts.items.length} frames · ${pickCount} picks · ${dateLabel}</div>
	</div>
	<div class="filters" role="toolbar" aria-label="Filter proof frames">
		<button type="button" data-filter="all" aria-pressed="true">All (${opts.items.length})</button>
		<button type="button" data-filter="pick" aria-pressed="false">Picks (${pickCount})</button>
		<button type="button" data-filter="3plus" aria-pressed="false">★ 3+</button>
	</div>
</header>
<main id="grid">
${cardsHtml}
</main>
<script>
const btns = document.querySelectorAll('[data-filter]');
const cards = document.querySelectorAll('.card');
btns.forEach((btn) => {
	btn.addEventListener('click', () => {
		const mode = btn.getAttribute('data-filter');
		btns.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
		cards.forEach((c) => {
			const flag = c.getAttribute('data-flag');
			const rating = Number(c.getAttribute('data-rating') || '0');
			const show = mode === 'all' || (mode === 'pick' && flag === 'pick') || (mode === '3plus' && rating >= 3);
			c.hidden = !show;
		});
	});
});
</script>
</body>
</html>`
}

export function buildShootProofZip(opts: {
	sessionTitle: string
	includeHtmlProof: boolean
	items: ReadonlyArray<ProofExportItem>
	exportedAtIso?: string
}): Uint8Array {
	const files: Record<string, Uint8Array> = {}
	const usedNames = new Set<string>()
	const manifestEntries: Array<Omit<ProofExportItem, 'imageBytes'> & { relPath: string }> = []

	for (let i = 0; i < opts.items.length; i++) {
		const item = opts.items[i]!
		let safeName = sanitizeZipFileName(item.fileName, i)
		if (usedNames.has(safeName.toLowerCase())) {
			const dot = safeName.lastIndexOf('.')
			const stem = dot > 0 ? safeName.slice(0, dot) : safeName
			const ext = dot > 0 ? safeName.slice(dot) : '.jpg'
			safeName = `${stem}_${i + 1}${ext}`
		}
		usedNames.add(safeName.toLowerCase())

		const relPath = opts.includeHtmlProof ? `images/${safeName}` : safeName
		files[relPath] = item.imageBytes
		manifestEntries.push({
			fileName: safeName,
			title: item.title,
			rating: item.rating,
			flag: item.flag,
			width: item.width,
			height: item.height,
			relPath
		})
	}

	if (opts.includeHtmlProof) {
		const html = buildClientProofHtml({
			sessionTitle: opts.sessionTitle,
			exportedAtIso: opts.exportedAtIso ?? new Date().toISOString(),
			items: manifestEntries
		})
		files['index.html'] = strToU8(html)
	}

	return zipSync(files, { level: 6 })
}
