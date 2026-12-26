// ImageLab Recette QA — Standalone HTML Studio Builder
// ----------------------------------------------------
// Bundles data/*.json + schema + template + live coverage + studio CSS/JS + brand logo
// into a zero-server, offline-capable single HTML file (.agent/skills/recette-qa/recette-studio.html).

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const SKILL_ROOT = resolve(__dirname, '..')
const REPO_ROOT = resolve(SKILL_ROOT, '..', '..', '..')
const DATA_DIR = join(SKILL_ROOT, 'data')
const CAMPAIGNS_DIR = join(SKILL_ROOT, 'campaigns')
const STUDIO_DIR = join(SKILL_ROOT, 'studio')

function readText(absPath) {
	return readFileSync(absPath, 'utf8')
}

function collectLiveRegistries() {
	const toolsSrc = readText(join(REPO_ROOT, 'src/lib/toolRegistry.ts'))
	const toolsMatch = toolsSrc.match(/ALL_TOOL_IDS[^=]*=\s*\[([\s\S]*?)\]/)?.[1] ?? ''
	const tools = [...toolsMatch.matchAll(/'([^']+)'/g)].map((m) => m[1])

	const blendSrc = readText(join(REPO_ROOT, 'src/lib/blendModes.ts'))
	const blends = [...blendSrc.matchAll(/^\s+id:\s*'([^']+)'/gm)].map((m) => m[1])

	const fltSrc = readText(join(REPO_ROOT, 'src/lib/filterCatalog.ts'))
	const fltLines = fltSrc.split(/\r?\n/)
	const filters = []
	for (let i = 0; i < fltLines.length; i++) {
		const m = fltLines[i].match(/^\t\t?id:\s*'([^']+)'/)
		if (!m) continue
		const chunk = fltLines.slice(i, i + 10).join('\n')
		if (/category:\s*'[^']+'/.test(chunk)) filters.push(m[1])
	}

	const brushSrc = readText(join(REPO_ROOT, 'src/lib/brush/defaultBrushes.ts'))
	const brushes = [
		...brushSrc.matchAll(/id:\s*'([^']+)',\s*\n\s*name:\s*'[^']+',\s*\n\s*folder:\s*'[^']+'/g)
	].map((m) => m[1])

	const rawSrc = readText(join(REPO_ROOT, 'src/lib/raw/rawFormats.ts'))
	const rawMatch = rawSrc.match(/RAW_EXTENSIONS\s*=\s*\[([\s\S]*?)\]/)?.[1] ?? ''
	const rawFormats = [...rawMatch.matchAll(/'([^']+)'/g)].map((m) => m[1])

	const studioDir = join(REPO_ROOT, 'src/components/studio')
	const dialogs = []
	function walk(dir) {
		for (const ent of readdirSync(dir, { withFileTypes: true })) {
			const full = join(dir, ent.name)
			if (ent.isDirectory()) walk(full)
			else if (ent.name.endsWith('Dialog.tsx')) dialogs.push(ent.name)
		}
	}
	walk(studioDir)
	dialogs.sort()
	return { tools, blends, filters, brushes, rawFormats, dialogs }
}

const manifest = JSON.parse(readText(join(DATA_DIR, 'manifest.json')))
const schema = JSON.parse(readText(join(SKILL_ROOT, 'schema/recette.schema.json')))
const template = JSON.parse(readText(join(DATA_DIR, 'template.example.json')))

const pages = manifest.files.map((file) => {
	const doc = JSON.parse(readText(join(DATA_DIR, file)))
	return { file, ...doc.page }
})

const covered = {
	tools: new Set(),
	blends: new Set(),
	filters: new Set(),
	brushes: new Set(),
	rawFormats: new Set(),
	dialogs: new Set()
}
for (const page of pages) {
	for (const sm of page.subModules) {
		for (const tl of sm.tools) {
			for (const ft of tl.features) {
				if (!ft.coverageRefs) continue
				for (const key of Object.keys(covered)) {
					for (const item of ft.coverageRefs[key] ?? []) covered[key].add(item)
				}
			}
		}
	}
}

const live = collectLiveRegistries()
const coverage = {}
for (const [key, list] of Object.entries(live)) {
	const missing = list.filter((x) => !covered[key].has(x))
	coverage[key] = { total: list.length, covered: list.length - missing.length, missing }
}

const logoPath = join(REPO_ROOT, 'public/icons/logo-app@64.png')
const logoDataUri = existsSync(logoPath)
	? `data:image/png;base64,${readFileSync(logoPath).toString('base64')}`
	: ''

const css = readText(join(STUDIO_DIR, 'styles.css'))
const js = readText(join(STUDIO_DIR, 'app.js'))

const campaigns = []
if (existsSync(CAMPAIGNS_DIR)) {
	for (const file of readdirSync(CAMPAIGNS_DIR).sort().reverse()) {
		if (!file.endsWith('.json')) continue
		try {
			const parsed = JSON.parse(readText(join(CAMPAIGNS_DIR, file)))
			const cmp = parsed.campaign ?? parsed
			if (cmp?.id && cmp?.results && typeof cmp.results === 'object') {
				campaigns.push(cmp)
			}
		} catch {
			// Skip unreadable campaign JSON files
		}
	}
}

const bundle = {
	builtAt: new Date().toISOString(),
	manifest,
	pages,
	coverage,
	schema,
	template,
	campaigns
}

const safeJson = JSON.stringify(bundle).replace(/</g, '\\u003c').replace(/-->/g, '--\\u003e')

const html = `<!doctype html>
<html lang="fr">
	<head>
		<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1" />
		<meta name="color-scheme" content="light dark" />
		<script>
			try {
				document.querySelector('meta[name="color-scheme"]').content =
					localStorage.getItem('imagelab-recette-scheme') ?? 'light'
			} catch {
				document.querySelector('meta[name="color-scheme"]').content = 'light'
			}
		</script>
		<title>ImageLab — Recette QA Studio (${manifest.targetRelease})</title>
		<style>
${css}
		</style>
	</head>
	<body>
		<div class="studio-app" id="studio-app">
			<header class="app-bar">
				<div class="brand-lockup">
					${logoDataUri ? `<img class="brand-logo" src="${logoDataUri}" alt="ImageLab" width="24" height="24" />` : ''}
					<span class="brand-title">ImageLab</span>
					<span class="brand-sub">Recette QA · ${manifest.targetRelease}</span>
				</div>

				<nav class="segmented" role="tablist" aria-label="Vues de la recette">
					<button type="button" class="seg-btn" role="tab" data-view="exec" aria-selected="true" id="tab-exec">
						Tests
					</button>
					<button type="button" class="seg-btn" role="tab" data-view="rtm" aria-selected="false" id="tab-rtm">
						Bilan &amp; Suivi
					</button>
					<button type="button" class="seg-btn" role="tab" data-view="editor" aria-selected="false" id="tab-editor" hidden>
						Éditeur &amp; JSON
					</button>
					<button type="button" class="seg-btn" role="tab" data-view="campaigns" aria-selected="false" id="tab-campaigns">
						Campagnes &amp; Rapports
					</button>
				</nav>

				<div class="app-bar-spacer"></div>

				<div class="app-bar-actions">
					<button type="button" id="go-nogo-pill" class="go-pill is-pending" title="Voir l'avancement global et les critères de validation">
						Calcul...
					</button>
					<select id="campaign-quick-select" class="filter-select" aria-label="Campagne active" title="Campagne active"></select>
					<div class="segmented" role="group" aria-label="Mode d'affichage">
						<button type="button" class="seg-btn" data-ui-mode="tester" aria-pressed="true" title="Vue claire pour testeurs (sans jargon ni fichiers de code)">Testeur</button>
						<button type="button" class="seg-btn" data-ui-mode="tech" aria-pressed="false" title="Vue complète développeur (sources, tests auto, éditeur JSON)">Tech</button>
					</div>
					<div class="segmented" role="group" aria-label="Thème visuel">
						<button type="button" class="seg-btn" data-scheme="light" aria-pressed="false" title="Atelier Papier Écru">Clair</button>
						<button type="button" class="seg-btn" data-scheme="dark" aria-pressed="false" title="Atelier Darkroom Espresso">Sombre</button>
						<button type="button" class="seg-btn" data-scheme="light dark" aria-pressed="false" title="Suivre le système">Auto</button>
					</div>
					<button type="button" id="btn-help" class="icon-btn" title="Raccourcis clavier & Aide">?</button>
				</div>
			</header>

			<div class="studio-body" id="studio-body">
				<aside class="sidebar" id="sidebar" aria-label="Sommaire des tests">
					<div class="sidebar-head">
						<div class="sidebar-top-row">
							<span class="sidebar-label" id="sidebar-label">Sommaire des tests</span>
							<button type="button" id="btn-toggle-tree" class="btn-ghost btn" style="padding:2px 6px;font-size:11px" aria-expanded="false">
								Tout déplier
							</button>
						</div>
					</div>
					<div class="sidebar-tree" id="sidebar-tree"></div>
				</aside>

				<main class="main-stage" id="main-stage">
					<div class="filter-bar" id="filter-bar">
						<div class="search-wrap">
							<input type="search" id="search-input" class="search-input" placeholder="Rechercher un outil, un effet, une étape..." aria-label="Rechercher dans la recette" />
							<span class="search-kbd">/</span>
						</div>
						<select id="f-status" class="filter-select" aria-label="Filtrer par statut">
							<option value="all">Statut : Tous</option>
							<option value="todo">À tester</option>
							<option value="pass">Réussi (Pass)</option>
							<option value="fail">Échec (Fail)</option>
							<option value="blocked">Bloqué</option>
							<option value="na">Non applicable (N/A)</option>
						</select>
						<select id="f-priority" class="filter-select" aria-label="Filtrer par priorité">
							<option value="all">Priorité : Toutes</option>
							<option value="P0">P0 · Indispensable</option>
							<option value="P1">P1 · Important</option>
							<option value="P2">P2 · Secondaire</option>
							<option value="P3">P3 · Mineur</option>
						</select>
						<select id="f-cost" class="filter-select" aria-label="Filtrer par accès">
							<option value="all">Accès : Tous</option>
							<option value="free">Gratuit (local)</option>
							<option value="byok">Clé API requise</option>
						</select>
						<select id="f-runtime" class="filter-select" aria-label="Filtrer par version">
							<option value="all">Version : Toutes</option>
							<option value="both">Web &amp; App Bureau</option>
							<option value="tauri">App Bureau seul</option>
							<option value="web">Navigateur seul</option>
						</select>
						<select id="f-type" class="filter-select" aria-label="Filtrer par catégorie">
							<option value="all">Catégorie : Toutes</option>
							<option value="nominal">Fonctionnement normal</option>
							<option value="visuel">Rendu visuel</option>
							<option value="e2e">Parcours complet</option>
							<option value="securite">Sécurité</option>
							<option value="persistance">Sauvegarde</option>
							<option value="interop">Import / Export</option>
							<option value="perf-gpu">Fluidité</option>
							<option value="undo-redo">Annuler / Rétablir</option>
							<option value="a11y-clavier">Clavier &amp; Confort</option>
							<option value="limite">Cas limite</option>
							<option value="erreur">Gestion d'erreur</option>
						</select>
						<button type="button" id="btn-reset-filters" class="btn-ghost btn" hidden>Effacer</button>
					</div>

					<div class="stage-scroll" id="stage-scroll">
						<div class="stage-inner" id="stage-inner"></div>
					</div>
				</main>
			</div>
		</div>

		<!-- Native Modal: Add/Edit Test Case or Entity -->
		<dialog id="author-dialog" class="atelier-dialog" closedby="any" aria-labelledby="author-dialog-title">
			<div class="dialog-head">
				<h1 id="author-dialog-title">Ajouter un élément</h1>
				<button type="button" class="icon-btn" data-close-dialog="author-dialog" aria-label="Fermer">✕</button>
			</div>
			<form method="dialog" id="author-form">
				<div class="dialog-body" id="author-dialog-body"></div>
				<div class="dialog-foot">
					<button type="button" class="btn" data-close-dialog="author-dialog">Annuler</button>
					<button type="submit" class="btn btn-primary" value="save">Enregistrer</button>
				</div>
			</form>
		</dialog>

		<!-- Native Modal: Keyboard Shortcuts & Help -->
		<dialog id="help-dialog" class="atelier-dialog" closedby="any" aria-labelledby="help-dialog-title">
			<div class="dialog-head">
				<h1 id="help-dialog-title">Guide Rapide &amp; Raccourcis Clavier</h1>
				<button type="button" class="icon-btn" data-close-dialog="help-dialog" aria-label="Fermer" autofocus>✕</button>
			</div>
			<div class="dialog-body">
				<div class="two-col">
					<div class="panel-card" style="padding:12px">
						<h3>Tester rapidement au clavier</h3>
						<ul class="ac-list" style="padding-left:16px">
							<li><strong class="mono">/</strong> : Lancer une recherche instantanée</li>
							<li><strong class="mono">J / K</strong> : Passer au test suivant / précédent</li>
							<li><strong class="mono">P</strong> : Marquer <strong>Pass</strong> (conforme)</li>
							<li><strong class="mono">F</strong> : Marquer <strong>Fail</strong> (anomalie constatée)</li>
							<li><strong class="mono">B</strong> : Marquer <strong>Bloqué</strong> (impossible de finir le test)</li>
							<li><strong class="mono">N</strong> : Marquer <strong>N/A</strong> (non applicable, ex. matériel absent)</li>
							<li><strong class="mono">R</strong> : Remettre à <strong>À tester</strong></li>
							<li><strong class="mono">Ctrl+V</strong> dans une zone de note : coller directement une capture d'écran</li>
						</ul>
					</div>
					<div class="panel-card" style="padding:12px">
						<h3>Comment remonter vos résultats</h3>
						<ul class="ac-list" style="padding-left:16px">
							<li><strong>1.</strong> Parcourez les catégories dans le sommaire à gauche et cochez les étapes effectuées.</li>
							<li><strong>2.</strong> Si un test échoue, cliquez <strong>Fail</strong>, décrivez brièvement ce qui s'est passé et collez une capture d'écran avec <strong>Ctrl+V</strong>.</li>
							<li><strong>3.</strong> À la fin, ouvrez <strong>Campagnes &amp; Rapports</strong> et cliquez <strong>Rapport d'anomalies (.md)</strong> pour transmettre le bilan complet (les détails techniques sont ajoutés automatiquement).</li>
							<li><strong>4.</strong> Le bouton <strong>Tech</strong> en haut à droite affiche les fichiers de code et l'éditeur JSON pour l'équipe de développement.</li>
						</ul>
					</div>
				</div>
			</div>
			<div class="dialog-foot">
				<button type="button" class="btn btn-primary" data-close-dialog="help-dialog">Fermer</button>
			</div>
		</dialog>

		<!-- Native Modal: Screenshot Lightbox -->
		<dialog id="lightbox-dialog" class="atelier-dialog" closedby="any" aria-labelledby="lightbox-title" style="width:min(960px,96vw)">
			<div class="dialog-head">
				<h1 id="lightbox-title">Preuve visuelle</h1>
				<button type="button" class="icon-btn" data-close-dialog="lightbox-dialog" aria-label="Fermer" autofocus>✕</button>
			</div>
			<div class="dialog-body">
				<img id="lightbox-img" class="lightbox-img" alt="Capture de preuve QA" />
			</div>
		</dialog>

		<div id="toast" class="toast" role="status" aria-live="polite"></div>

		<script type="application/json" id="recette-bundle">${safeJson}</script>
		<script>
${js}
		</script>
	</body>
</html>
`

const outPath = join(SKILL_ROOT, 'recette-studio.html')
writeFileSync(outPath, html, 'utf8')
const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1)
console.log(
	`✔ Built standalone ${outPath} (${kb} KB, ${pages.length} pages, ${campaigns.length} bundled campaign(s))`
)
