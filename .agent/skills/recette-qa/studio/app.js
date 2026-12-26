// ImageLab Recette QA Studio — Client Engine
// ------------------------------------------
// Zero-dependency offline ES2023 app supporting 4-level QA authoring, step-by-step execution,
// screenshot evidence (IndexedDB), RTM Go/No-Go tracking, JSON import/export & Markdown bug reports.

;(() => {
	'use strict'

	const BUNDLE = JSON.parse(document.getElementById('recette-bundle').textContent)
	const LS_STATE_KEY = 'imagelab-recette-state-v1'
	const LS_CUSTOM_PAGES_KEY = 'imagelab-recette-custom-pages-v1'
	const LS_SCHEME_KEY = 'imagelab-recette-scheme'
	const LS_UI_MODE_KEY = 'imagelab-recette-ui-mode'
	const IDB_NAME = 'imagelab-recette-evidence'
	const IDB_STORE = 'shots'

	const STATUS_LABELS = {
		todo: 'À tester',
		pass: 'Pass',
		fail: 'Fail',
		blocked: 'Bloqué',
		na: 'N/A'
	}

	const TYPE_LABELS = {
		nominal: 'Normal',
		visuel: 'Visuel',
		e2e: 'Parcours complet',
		securite: 'Sécurité',
		persistance: 'Sauvegarde',
		interop: 'Import / Export',
		'perf-gpu': 'Fluidité',
		'undo-redo': 'Annuler / Rétablir',
		'a11y-clavier': 'Clavier & Confort',
		limite: 'Cas limite',
		erreur: "Gestion d'erreur"
	}

	const RUNTIME_LABELS = {
		both: 'Web & Bureau',
		tauri: 'App Bureau',
		web: 'Navigateur'
	}

	const AUTO_LABELS = {
		manual: 'Manuel',
		'auto-js': 'Auto JS',
		'auto-rust': 'Auto Rust',
		hybrid: 'Manuel + Auto'
	}

	const MATURITY_LABELS = {
		stable: 'Stable',
		beta: 'Bêta',
		experimental: 'Expérimental',
		planned: 'Planifié'
	}

	const PRIO_LABELS = {
		P0: 'P0 · Indispensable',
		P1: 'P1 · Important',
		P2: 'P2 · Secondaire',
		P3: 'P3 · Mineur'
	}

	const COVERAGE_LABELS = {
		tools: 'Outils',
		blends: 'Modes de fusion',
		filters: 'Filtres',
		brushes: 'Pinceaux',
		rawFormats: 'Formats photo RAW',
		dialogs: 'Fenêtres du studio'
	}

	// ---------- Safe Persistence & IndexedDB Shots ----------

	function loadJsonStorage(key, fallback) {
		try {
			const raw = localStorage.getItem(key)
			return raw ? JSON.parse(raw) : fallback
		} catch {
			return fallback
		}
	}

	function saveJsonStorage(key, val) {
		try {
			localStorage.setItem(key, JSON.stringify(val))
		} catch {
			showToast('Stockage local saturé — exportez votre campagne en JSON.')
		}
	}

	const shotCache = new Map()
	let idbPromise = null

	function openEvidenceDb() {
		if (idbPromise) return idbPromise
		idbPromise = new Promise((resolve) => {
			try {
				const req = indexedDB.open(IDB_NAME, 1)
				req.onupgradeneeded = () => {
					const db = req.result
					if (!db.objectStoreNames.contains(IDB_STORE)) {
						db.createObjectStore(IDB_STORE, { keyPath: 'id' })
					}
				}
				req.onsuccess = () => resolve(req.result)
				req.onerror = () => resolve(null)
			} catch {
				resolve(null)
			}
		})
		return idbPromise
	}

	async function loadAllShots() {
		const db = await openEvidenceDb()
		if (!db) return
		await new Promise((resolve) => {
			const tx = db.transaction(IDB_STORE, 'readonly')
			const req = tx.objectStore(IDB_STORE).getAll()
			req.onsuccess = () => {
				for (const item of req.result ?? []) shotCache.set(item.id, item)
				resolve()
			}
			req.onerror = () => resolve()
		})
	}

	async function putShot(shot) {
		shotCache.set(shot.id, shot)
		const db = await openEvidenceDb()
		if (!db) return
		await new Promise((resolve) => {
			const tx = db.transaction(IDB_STORE, 'readwrite')
			tx.objectStore(IDB_STORE).put(shot)
			tx.oncomplete = () => resolve()
			tx.onerror = () => resolve()
		})
	}

	async function removeShot(id) {
		shotCache.delete(id)
		const db = await openEvidenceDb()
		if (!db) return
		await new Promise((resolve) => {
			const tx = db.transaction(IDB_STORE, 'readwrite')
			tx.objectStore(IDB_STORE).delete(id)
			tx.oncomplete = () => resolve()
			tx.onerror = () => resolve()
		})
	}

	// ---------- Application State ----------

	function createDefaultCampaign(name = 'Pass 1 — Alpha 0.1.0') {
		return {
			id: `cmp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
			name,
			tester: 'Elie',
			version: BUNDLE.manifest.targetRelease,
			osDpi: 'Windows 11 · 125 % DPI',
			runtime: 'Tauri Desktop + Edge',
			createdAt: new Date().toISOString().slice(0, 10),
			results: {} // { [tcId]: { status, steps: boolean[], note, shotIds: string[], updatedAt } }
		}
	}

	const savedState = loadJsonStorage(LS_STATE_KEY, null)
	const customPages = loadJsonStorage(LS_CUSTOM_PAGES_KEY, null)
	const savedUiMode = (() => {
		try {
			const v = localStorage.getItem(LS_UI_MODE_KEY)
			return v === 'tech' ? 'tech' : 'tester'
		} catch {
			return 'tester'
		}
	})()

	const bundledCampaigns = Array.isArray(BUNDLE.campaigns)
		? structuredClone(BUNDLE.campaigns).filter((c) => c?.id && c?.results)
		: []

	function initCampaignState() {
		const savedList = Array.isArray(savedState?.campaigns)
			? structuredClone(savedState.campaigns)
			: []
		if (savedList.length === 0) {
			const list = bundledCampaigns.length ? bundledCampaigns : [createDefaultCampaign()]
			return { campaigns: list, activeCampaignId: list[0].id }
		}
		let switchedToBundled = null
		for (const bc of bundledCampaigns) {
			const idx = savedList.findIndex((c) => c.id === bc.id)
			if (idx < 0) {
				savedList.unshift(bc)
				if (!switchedToBundled && Object.keys(bc.results ?? {}).length > 0) {
					switchedToBundled = bc.id
				}
			} else {
				const cur = savedList[idx]
				const curCount = Object.keys(cur.results ?? {}).length
				const bcCount = Object.keys(bc.results ?? {}).length
				const bcNewer = bc.updatedAt && (!cur.updatedAt || bc.updatedAt > cur.updatedAt)
				if (bcNewer && bcCount >= curCount) {
					savedList[idx] = bc
				}
			}
		}
		let activeId = savedState?.activeCampaignId ?? savedList[0].id
		const active = savedList.find((c) => c.id === activeId) ?? savedList[0]
		if (switchedToBundled && Object.keys(active?.results ?? {}).length === 0) {
			activeId = switchedToBundled
		}
		if (!savedList.some((c) => c.id === activeId)) {
			activeId = savedList[0].id
		}
		return { campaigns: savedList, activeCampaignId: activeId }
	}

	const initialCampaigns = initCampaignState()

	const state = {
		pages:
			Array.isArray(customPages) && customPages.length > 0
				? customPages
				: structuredClone(BUNDLE.pages),
		hasCustomPages: Array.isArray(customPages) && customPages.length > 0,
		uiMode: savedUiMode, // 'tester' (default, plain French) | 'tech' (dev paths & JSON editor)
		view: 'exec',
		scope: { level: 'all', id: null }, // level: all | page | sm | tool | feature
		focusedTestId: null,
		openNodes: new Set(['P1']),
		filters: {
			q: '',
			status: 'all',
			priority: 'all',
			cost: 'all',
			runtime: 'all',
			type: 'all'
		},
		editorTarget: 'P1',
		campaigns: initialCampaigns.campaigns,
		activeCampaignId: initialCampaigns.activeCampaignId
	}

	function activeCampaign() {
		return state.campaigns.find((c) => c.id === state.activeCampaignId) ?? state.campaigns[0]
	}

	function getResult(tcId) {
		const cmp = activeCampaign()
		return (
			cmp.results[tcId] ?? {
				status: 'todo',
				steps: [],
				note: '',
				shotIds: [],
				updatedAt: null
			}
		)
	}

	function updateResult(tcId, patch) {
		const cmp = activeCampaign()
		const cur = getResult(tcId)
		cmp.results[tcId] = {
			...cur,
			...patch,
			updatedAt: new Date().toISOString()
		}
		persistState()
	}

	function persistState() {
		saveJsonStorage(LS_STATE_KEY, {
			activeCampaignId: state.activeCampaignId,
			campaigns: state.campaigns
		})
	}

	function persistPages() {
		state.hasCustomPages = true
		saveJsonStorage(LS_CUSTOM_PAGES_KEY, state.pages)
	}

	// ---------- Flatten & Stats Helpers ----------

	function allFeatureEntries() {
		const list = []
		for (const page of state.pages) {
			for (const sm of page.subModules) {
				for (const tl of sm.tools) {
					for (const ft of tl.features) {
						list.push({ page, sm, tl, ft })
					}
				}
			}
		}
		return list
	}

	function allTestEntries() {
		const list = []
		for (const entry of allFeatureEntries()) {
			for (const tc of entry.ft.tests) {
				list.push({ ...entry, tc })
			}
		}
		return list
	}

	function computeStats(testEntries) {
		const counts = {
			total: testEntries.length,
			todo: 0,
			pass: 0,
			fail: 0,
			blocked: 0,
			na: 0,
			p0Total: 0,
			p0Applicable: 0,
			p0Pass: 0,
			p0Fail: 0,
			p0Na: 0,
			p1Total: 0,
			p1Applicable: 0,
			p1Pass: 0,
			p1Fail: 0,
			p1Na: 0
		}
		for (const { tc } of testEntries) {
			const st = getResult(tc.id).status
			counts[st] = (counts[st] ?? 0) + 1
			if (tc.priority === 'P0') {
				counts.p0Total++
				if (st === 'na') counts.p0Na++
				else counts.p0Applicable++
				if (st === 'pass') counts.p0Pass++
				if (st === 'fail') counts.p0Fail++
			}
			if (tc.priority === 'P1') {
				counts.p1Total++
				if (st === 'na') counts.p1Na++
				else counts.p1Applicable++
				if (st === 'pass') counts.p1Pass++
				if (st === 'fail') counts.p1Fail++
			}
		}
		const executed = counts.total - counts.todo
		counts.pctDone = counts.total ? Math.round((executed / counts.total) * 100) : 0
		counts.pctPass = counts.total ? Math.round((counts.pass / counts.total) * 100) : 0
		counts.p0PassRate = counts.p0Applicable
			? Math.round((counts.p0Pass / counts.p0Applicable) * 100)
			: 100
		counts.p1PassRate = counts.p1Applicable
			? Math.round((counts.p1Pass / counts.p1Applicable) * 100)
			: 100
		return counts
	}

	function computeGlobalVerdict() {
		const all = allTestEntries()
		const s = computeStats(all)
		const coverageEntries = Object.values(BUNDLE.coverage)
		const totalCoverageItems = coverageEntries.reduce((acc, c) => acc + (c.total ?? 0), 0)
		const coveredItems = coverageEntries.reduce((acc, c) => acc + (c.covered ?? 0), 0)
		const unmappedCount = coverageEntries.reduce((acc, c) => acc + (c.missing?.length ?? 0), 0)
		const gates = BUNDLE.manifest.releaseGates
		const checks = [
			{
				label: 'Zéro échec P0 bloquant',
				ok: s.p0Fail <= gates.maxP0Failures,
				detail: `${s.p0Fail} fail P0 (max ${gates.maxP0Failures})`
			},
			{
				label: `Taux Pass P0 = ${gates.minP0PassRatePct} %`,
				ok: s.p0PassRate >= gates.minP0PassRatePct,
				warn: s.p0Fail === 0 && s.p0Pass < s.p0Applicable,
				detail: `${s.p0Pass}/${s.p0Applicable} P0 validés (${s.p0PassRate} %)${s.p0Na ? ` · ${s.p0Na} N/A` : ''}`
			},
			{
				label: `Taux Pass P1 >= ${gates.minP1PassRatePct} %`,
				ok: s.p1PassRate >= gates.minP1PassRatePct,
				warn: s.p1Fail === 0 && s.p1PassRate < gates.minP1PassRatePct,
				detail: `${s.p1Pass}/${s.p1Applicable} P1 validés (${s.p1PassRate} %)${s.p1Na ? ` · ${s.p1Na} N/A` : ''}`
			},
			{
				label: 'Couverture registre codebase 100 %',
				ok: unmappedCount === 0,
				detail:
					unmappedCount === 0
						? `${coveredItems}/${totalCoverageItems} éléments atomiques couverts`
						: `${unmappedCount} non couverts`
			}
		]
		let verdict = 'pending'
		if (s.p0Fail > 0 || unmappedCount > 0) verdict = 'nogo'
		else if (checks.every((c) => c.ok)) verdict = 'go'
		return { verdict, stats: s, checks }
	}

	function matchesFilters(entry) {
		const { tc, ft, tl, sm, page } = entry
		const f = state.filters
		const res = getResult(tc.id)
		if (f.status !== 'all' && res.status !== f.status) return false
		if (f.priority !== 'all' && tc.priority !== f.priority) return false
		if (f.cost !== 'all' && tc.cost !== f.cost) return false
		if (f.runtime !== 'all' && tc.runtime !== f.runtime) return false
		if (f.type !== 'all' && tc.type !== f.type) return false
		if (f.q.trim()) {
			const needle = f.q.trim().toLowerCase()
			const hay = [
				page.id,
				page.name,
				sm.id,
				sm.name,
				tl.id,
				tl.name,
				ft.id,
				ft.name,
				ft.summary,
				tc.id,
				tc.title,
				tc.expectedResult,
				...(tc.needIds ?? []),
				...(tc.tags ?? []),
				...(ft.sourceFiles ?? []),
				...(ft.userNeeds ?? []).map((n) => `${n.id} ${n.story} ${n.persona}`),
				...(tc.steps ?? []).map((st) => `${st.action} ${st.expected}`),
				res.note ?? ''
			]
				.join(' ')
				.toLowerCase()
			if (!hay.includes(needle)) return false
		}
		return true
	}

	function scopedFeatureEntries() {
		const { level, id } = state.scope
		return allFeatureEntries().filter((e) => {
			if (level === 'all') return true
			if (level === 'page') return e.page.id === id
			if (level === 'sm') return e.sm.id === id
			if (level === 'tool') return e.tl.id === id
			if (level === 'feature') return e.ft.id === id
			return true
		})
	}

	// ---------- HTML Escape & Toast ----------

	function esc(str) {
		return String(str ?? '')
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;')
			.replace(/'/g, '&#39;')
	}

	let toastTimer = null
	function showToast(msg) {
		const el = document.getElementById('toast')
		el.textContent = msg
		el.classList.add('is-open')
		clearTimeout(toastTimer)
		toastTimer = setTimeout(() => el.classList.remove('is-open'), 2400)
	}

	// ---------- Theme Switcher (Modern Web Guidance) ----------

	function applyColorScheme(val, persist = true) {
		const meta = document.querySelector('meta[name="color-scheme"]')
		meta.content = val
		if (persist) {
			try {
				if (val === 'light dark') localStorage.removeItem(LS_SCHEME_KEY)
				else localStorage.setItem(LS_SCHEME_KEY, val)
			} catch {
				// Ignore storage failures
			}
		}
		document.querySelectorAll('[data-scheme]').forEach((btn) => {
			btn.setAttribute('aria-pressed', String(btn.dataset.scheme === val))
		})
	}

	window.addEventListener('storage', (ev) => {
		if (ev.key === LS_SCHEME_KEY) {
			applyColorScheme(ev.newValue ?? 'light dark', false)
		}
	})

	function applyUiMode(mode, persist = true) {
		state.uiMode = mode === 'tech' ? 'tech' : 'tester'
		if (state.uiMode === 'tester' && state.view === 'editor') {
			state.view = 'exec'
		}
		if (persist) {
			try {
				localStorage.setItem(LS_UI_MODE_KEY, state.uiMode)
			} catch {
				// Ignore storage failures
			}
		}
	}

	// ---------- Render: Header Controls ----------

	function renderHeader() {
		const isTech = state.uiMode === 'tech'
		const { verdict, stats } = computeGlobalVerdict()
		const pill = document.getElementById('go-nogo-pill')
		pill.className = `go-pill is-${verdict}`
		if (verdict === 'go') {
			pill.textContent = isTech
				? `GO ALPHA · ${stats.pass}/${stats.total}`
				: `PRÊT · ${stats.pass}/${stats.total}`
		} else if (verdict === 'nogo') {
			pill.textContent = isTech
				? `NO-GO · ${stats.p0Fail} P0 FAIL`
				: `BLOQUÉ · ${stats.p0Fail} échec(s) P0`
		} else {
			pill.textContent = `EN COURS · ${stats.pass}/${stats.total} (${stats.pctDone} %)`
		}

		const tabExec = document.getElementById('tab-exec')
		const tabRtm = document.getElementById('tab-rtm')
		const tabEditor = document.getElementById('tab-editor')
		const sidebarLabel = document.getElementById('sidebar-label')
		const searchInput = document.getElementById('search-input')
		if (tabExec) tabExec.textContent = isTech ? 'Exécution' : 'Tests'
		if (tabRtm) tabRtm.textContent = isTech ? 'Traçabilité (RTM)' : 'Bilan & Suivi'
		if (tabEditor) tabEditor.hidden = !isTech
		if (sidebarLabel)
			sidebarLabel.textContent = isTech ? 'Arborescence · 4 niveaux' : 'Sommaire des tests'
		if (searchInput) {
			searchInput.placeholder = isTech
				? 'Rechercher ID (BES/TC/FT), outil, étape, fichier...'
				: 'Rechercher un outil, un effet, une étape...'
		}

		document.querySelectorAll('[data-ui-mode]').forEach((btn) => {
			btn.setAttribute('aria-pressed', String(btn.dataset.uiMode === state.uiMode))
		})

		const sel = document.getElementById('campaign-quick-select')
		sel.innerHTML = state.campaigns
			.map(
				(c) =>
					`<option value="${esc(c.id)}" ${c.id === state.activeCampaignId ? 'selected' : ''}>${esc(c.name)}</option>`
			)
			.join('')

		document.querySelectorAll('[data-view]').forEach((btn) => {
			btn.setAttribute('aria-selected', String(btn.dataset.view === state.view))
		})

		const body = document.getElementById('studio-body')
		const sidebar = document.getElementById('sidebar')
		const filterBar = document.getElementById('filter-bar')
		const showTree = state.view === 'exec'
		sidebar.hidden = !showTree
		body.classList.toggle('full-width', !showTree)
		filterBar.hidden = state.view !== 'exec' && state.view !== 'rtm'

		const hasFilter =
			state.filters.q.trim() !== '' ||
			state.filters.status !== 'all' ||
			state.filters.priority !== 'all' ||
			state.filters.cost !== 'all' ||
			state.filters.runtime !== 'all' ||
			state.filters.type !== 'all'
		document.getElementById('btn-reset-filters').hidden = !hasFilter
	}

	// ---------- Render: 4-Level Hierarchical Sidebar Tree ----------

	function miniBarHtml(s) {
		const t = s.total || 1
		const pPass = (s.pass / t) * 100
		const pFail = (s.fail / t) * 100
		const pBlk = (s.blocked / t) * 100
		return `
			<span class="tree-meta">
				${s.p0Fail > 0 ? '<span class="p0-dot" title="Échec P0 bloquant dans ce périmètre"></span>' : ''}
				<span class="mini-bar" aria-hidden="true">
					<span class="mini-bar-pass" style="width:${pPass}%"></span>
					<span class="mini-bar-fail" style="width:${pFail}%"></span>
					<span class="mini-bar-blocked" style="width:${pBlk}%"></span>
				</span>
				<span class="tree-count">${s.pass}/${s.total}</span>
			</span>
		`
	}

	function renderSidebar() {
		const isTech = state.uiMode === 'tech'
		const container = document.getElementById('sidebar-tree')
		const allTests = allTestEntries()
		const globalStats = computeStats(allTests)

		let html = `
			<button type="button" class="all-scope-btn ${state.scope.level === 'all' ? 'is-selected' : ''}" data-scope-level="all" data-scope-id="">
				<span>${isTech ? `Toutes les Grandes Pages (${state.pages.length})` : `Tous les tests (${allTests.length})`}</span>
				${miniBarHtml(globalStats)}
			</button>
		`

		for (const page of state.pages) {
			const pageTests = allTests.filter((e) => e.page.id === page.id)
			const ps = computeStats(pageTests)
			const pageOpen = state.openNodes.has(page.id) ? 'open' : ''
			const pageSel =
				state.scope.level === 'page' && state.scope.id === page.id ? 'is-selected' : ''

			html += `<details class="tree-details tree-lvl-page" data-node-id="${esc(page.id)}" ${pageOpen}>
				<summary class="tree-summary ${pageSel}">
					<button type="button" class="tree-node-btn" data-scope-level="page" data-scope-id="${esc(page.id)}" title="${esc(page.name)}">
						<span class="tree-id">${esc(page.id)}</span>
						<span class="tree-name">${esc(page.name)}</span>
					</button>
					${miniBarHtml(ps)}
				</summary>
				<div class="tree-children">`

			for (const sm of page.subModules) {
				const smTests = pageTests.filter((e) => e.sm.id === sm.id)
				const sms = computeStats(smTests)
				const smOpen = state.openNodes.has(sm.id) ? 'open' : ''
				const smSel = state.scope.level === 'sm' && state.scope.id === sm.id ? 'is-selected' : ''

				html += `<details class="tree-details tree-lvl-sm" data-node-id="${esc(sm.id)}" ${smOpen}>
					<summary class="tree-summary ${smSel}">
						<button type="button" class="tree-node-btn" data-scope-level="sm" data-scope-id="${esc(sm.id)}" title="${esc(sm.name)}">
							${isTech ? `<span class="tree-id">${esc(sm.id)}</span>` : ''}
							<span class="tree-name">${esc(sm.name)}</span>
						</button>
						${miniBarHtml(sms)}
					</summary>
					<div class="tree-children">`

				for (const tl of sm.tools) {
					const tlTests = smTests.filter((e) => e.tl.id === tl.id)
					const tls = computeStats(tlTests)
					const tlOpen = state.openNodes.has(tl.id) ? 'open' : ''
					const tlSel =
						state.scope.level === 'tool' && state.scope.id === tl.id ? 'is-selected' : ''

					html += `<details class="tree-details tree-lvl-tool" data-node-id="${esc(tl.id)}" ${tlOpen}>
						<summary class="tree-summary ${tlSel}">
							<button type="button" class="tree-node-btn" data-scope-level="tool" data-scope-id="${esc(tl.id)}" title="${esc(tl.name)}">
								${isTech ? `<span class="tree-id">${esc(tl.id)}</span>` : ''}
								<span class="tree-name">${esc(tl.name)}</span>
							</button>
							${miniBarHtml(tls)}
						</summary>
						<div class="tree-children">`

					for (const ft of tl.features) {
						const ftTests = tlTests.filter((e) => e.ft.id === ft.id)
						const fts = computeStats(ftTests)
						const ftSel =
							state.scope.level === 'feature' && state.scope.id === ft.id ? 'is-selected' : ''

						html += `<div class="tree-leaf ${ftSel}" data-scope-level="feature" data-scope-id="${esc(ft.id)}" title="${esc(ft.name)}">
							${isTech ? `<span class="tree-id">${esc(ft.id)}</span>` : ''}
							<span class="tree-name">${esc(ft.name)}</span>
							${miniBarHtml(fts)}
						</div>`
					}
					html += '</div></details>'
				}
				html += '</div></details>'
			}
			html += '</div></details>'
		}

		container.innerHTML = html
	}

	// ---------- Render: View 1 — Execution ----------

	function describeScope(entries) {
		const isTech = state.uiMode === 'tech'
		const { level, id } = state.scope
		const crumbs = [{ label: 'Recette ImageLab', level: 'all', id: '' }]
		if (level === 'all' || !entries.length) {
			return {
				crumbs,
				title: isTech ? 'Plan de Recette Complet — ImageLab' : 'Cahier de Tests — ImageLab',
				desc: isTech
					? `${state.pages.length} Grandes Pages · ${allFeatureEntries().length} Features · ${allTestEntries().length} Tests Fonctionnels traçables à 100 % sur le code source.`
					: `${allTestEntries().length} vérifications réparties en ${state.pages.length} grands chapitres. Cochez les étapes effectuées puis cliquez Pass, Fail, Bloqué ou N/A.`,
				addContext: null
			}
		}
		const first = entries[0]
		if (level === 'page') {
			crumbs.push({
				label: isTech ? `${first.page.id} · ${first.page.name}` : first.page.name,
				level: 'page',
				id: first.page.id
			})
			return {
				crumbs,
				title: isTech ? `${first.page.id} — ${first.page.name}` : first.page.name,
				desc: first.page.summary,
				addContext: { kind: 'sm', pageId: first.page.id }
			}
		}
		if (level === 'sm') {
			crumbs.push({ label: isTech ? first.page.id : first.page.name, level: 'page', id: first.page.id })
			crumbs.push({
				label: isTech ? `${first.sm.id} · ${first.sm.name}` : first.sm.name,
				level: 'sm',
				id: first.sm.id
			})
			return {
				crumbs,
				title: isTech ? `${first.sm.id} — ${first.sm.name}` : first.sm.name,
				desc: first.sm.description,
				addContext: { kind: 'tool', pageId: first.page.id, smId: first.sm.id }
			}
		}
		if (level === 'tool') {
			crumbs.push({ label: first.page.id, level: 'page', id: first.page.id })
			crumbs.push({ label: isTech ? first.sm.id : first.sm.name, level: 'sm', id: first.sm.id })
			crumbs.push({
				label: isTech ? `${first.tl.id} · ${first.tl.name}` : first.tl.name,
				level: 'tool',
				id: first.tl.id
			})
			return {
				crumbs,
				title: `${isTech ? `${first.tl.id} — ` : ''}${first.tl.name}${first.tl.hotkey ? ` (${first.tl.hotkey})` : ''}`,
				desc: first.tl.description,
				addContext: {
					kind: 'feature',
					pageId: first.page.id,
					smId: first.sm.id,
					toolId: first.tl.id
				}
			}
		}
		crumbs.push({ label: first.page.id, level: 'page', id: first.page.id })
		crumbs.push({ label: isTech ? first.sm.id : first.sm.name, level: 'sm', id: first.sm.id })
		crumbs.push({ label: isTech ? first.tl.id : first.tl.name, level: 'tool', id: first.tl.id })
		crumbs.push({ label: isTech ? first.ft.id : first.ft.name, level: 'feature', id: first.ft.id })
		return {
			crumbs,
			title: isTech ? `${first.ft.id} — ${first.ft.name}` : first.ft.name,
			desc: first.ft.summary,
			addContext: {
				kind: 'test',
				pageId: first.page.id,
				smId: first.sm.id,
				toolId: first.tl.id,
				featureId: first.ft.id
			}
		}
	}

	function renderExecutionView() {
		const isTech = state.uiMode === 'tech'
		const featureEntries = scopedFeatureEntries()
		const scopeTests = []
		const filteredFeatures = []

		for (const fe of featureEntries) {
			const matchingTests = []
			for (const tc of fe.ft.tests) {
				const entry = { ...fe, tc }
				scopeTests.push(entry)
				if (matchesFilters(entry)) matchingTests.push(tc)
			}
			if (matchingTests.length > 0) {
				filteredFeatures.push({ ...fe, matchingTests })
			}
		}

		const s = computeStats(scopeTests)
		const meta = describeScope(featureEntries)
		const t = s.total || 1

		const visibleTestIds = filteredFeatures.flatMap((f) => f.matchingTests.map((tc) => tc.id))
		if (!visibleTestIds.includes(state.focusedTestId)) {
			state.focusedTestId = visibleTestIds[0] ?? null
		}

		let html = `
			<section class="scope-card" aria-label="Synthèse du périmètre">
				<div class="breadcrumb">
					${meta.crumbs
						.map(
							(c, i) =>
								`${i > 0 ? '<span>›</span>' : ''}<button type="button" class="crumb-btn" data-scope-level="${esc(c.level)}" data-scope-id="${esc(c.id)}">${esc(c.label)}</button>`
						)
						.join('')}
				</div>
				<div class="scope-head">
					<div>
						<h1 class="scope-title">${esc(meta.title)}</h1>
						<p class="scope-desc">${esc(meta.desc)}</p>
					</div>
					${
						isTech
							? `<div style="display:flex;gap:6px;flex-wrap:wrap">
								${
									meta.addContext
										? `<button type="button" class="btn btn-soft" data-open-author='${esc(JSON.stringify(meta.addContext))}'>+ Ajouter ici</button>`
										: `<button type="button" class="btn btn-soft" data-open-author='{"kind":"page"}'>+ Nouvelle Grande Page</button>`
								}
							</div>`
							: ''
					}
				</div>
				<div class="kpi-grid">
					<div class="kpi-box"><span class="kpi-label">Avancement</span><span class="kpi-val accent">${s.pctDone} %</span></div>
					<div class="kpi-box"><span class="kpi-label">Pass</span><span class="kpi-val pass">${s.pass}</span></div>
					<div class="kpi-box"><span class="kpi-label">Fail</span><span class="kpi-val fail">${s.fail}</span></div>
					<div class="kpi-box"><span class="kpi-label">Bloqué</span><span class="kpi-val blocked">${s.blocked}</span></div>
					<div class="kpi-box"><span class="kpi-label">À tester</span><span class="kpi-val">${s.todo}</span></div>
					<div class="kpi-box"><span class="kpi-label">${isTech ? 'P0 Validés' : 'Indispensables (P0)'}</span><span class="kpi-val ${s.p0Fail > 0 ? 'fail' : 'pass'}">${s.p0Pass}/${s.p0Applicable}</span></div>
				</div>
				<div class="progress-track" aria-label="Barre de progression des tests">
					<div class="mini-bar-pass" style="width:${(s.pass / t) * 100}%"></div>
					<div class="mini-bar-fail" style="width:${(s.fail / t) * 100}%"></div>
					<div class="mini-bar-blocked" style="width:${(s.blocked / t) * 100}%"></div>
				</div>
			</section>
		`

		if (filteredFeatures.length === 0) {
			html += `<div class="empty-state">Aucun test ne correspond aux filtres actifs dans ce périmètre.<br/><br/><button type="button" class="btn btn-soft" id="btn-empty-reset">Réinitialiser les filtres</button></div>`
			return html
		}

		for (const { page, sm, tl, ft, matchingTests } of filteredFeatures) {
			const statusBadgeCls =
				ft.status === 'stable'
					? 'badge-stable'
					: ft.status === 'experimental'
						? 'badge-experimental'
						: ft.status === 'planned'
							? 'badge-planned'
							: 'badge-p1'

			const covChips = []
			if (isTech && ft.coverageRefs) {
				for (const [k, arr] of Object.entries(ft.coverageRefs)) {
					if (Array.isArray(arr) && arr.length) {
						covChips.push(
							`<span class="badge">${esc(COVERAGE_LABELS[k] ?? k)} : ${esc(arr.join(', '))}</span>`
						)
					}
				}
			}

			const featurePath = isTech
				? `${page.id} › ${sm.id} ${sm.name} › ${tl.id} ${tl.name}${tl.hotkey ? ` [${tl.hotkey}]` : ''}`
				: `${page.name} › ${tl.name}${tl.hotkey ? ` (Raccourci : ${tl.hotkey})` : ''}`

			html += `
				<article class="feature-card" id="card-${esc(ft.id)}">
					<header class="feature-head">
						<div style="min-width:0;flex:1">
							<div class="feature-path ${isTech ? 'mono' : ''}">${esc(featurePath)}</div>
							<div class="feature-title-row">
								${isTech ? `<span class="badge">${esc(ft.id)}</span>` : ''}
								<h2 class="feature-title">${esc(ft.name)}</h2>
								${
									isTech || ft.status !== 'stable'
										? `<span class="badge ${statusBadgeCls}">${esc(MATURITY_LABELS[ft.status] ?? ft.status)}</span>`
										: ''
								}
								${covChips.join('')}
							</div>
							<p class="feature-summary">${esc(ft.summary)}</p>
						</div>
						${
							isTech
								? `<button type="button" class="btn btn-ghost" style="font-size:11px" data-open-author='${esc(JSON.stringify({ kind: 'test', pageId: page.id, smId: sm.id, toolId: tl.id, featureId: ft.id }))}'>
									+ Test TC
								</button>`
								: ''
						}
					</header>

					${
						isTech
							? `<div class="source-strip">
								<strong>Sources :</strong>
								${ft.sourceFiles.map((sf) => `<span class="code-chip">${esc(sf)}</span>`).join('')}
								${
									ft.automatedTests?.length
										? `<strong>Auto :</strong>${ft.automatedTests.map((tf) => `<span class="code-chip">${esc(tf)}</span>`).join('')}`
										: ''
								}
							</div>`
							: ''
					}

					<div class="needs-section">
						${ft.userNeeds
							.map(
								(n) => `
							<div class="need-box">
								<div class="need-head">
									${isTech ? `<span class="badge badge-p1">${esc(n.id)}</span>` : ''}
									<span class="badge" title="Profil utilisateur">Profil : ${esc(n.persona)}</span>
									${isTech ? `<span class="badge">Valeur : ${esc(n.businessValue)}</span>` : ''}
								</div>
								<p class="need-story">${esc(n.story)}</p>
								<ul class="ac-list">
									${n.acceptanceCriteria.map((ac) => `<li>${esc(isTech ? ac : ac.replace(/^AC\d+\s*:\s*/, ''))}</li>`).join('')}
								</ul>
							</div>`
							)
							.join('')}
					</div>

					<div class="tests-section">
						${matchingTests.map((tc) => renderTestCaseCard(tc, { page, sm, tl, ft })).join('')}
					</div>
				</article>
			`
		}

		return html
	}

	function renderTestCaseCard(tc, ctx) {
		const isTech = state.uiMode === 'tech'
		const res = getResult(tc.id)
		const isFocused = state.focusedTestId === tc.id
		const shots = (res.shotIds ?? []).map((id) => shotCache.get(id)).filter(Boolean)

		const prioCls = `badge-${tc.priority.toLowerCase()}`
		const costBadge =
			tc.cost === 'byok'
				? `<span class="badge badge-byok">${isTech ? 'BYOK API' : 'Clé API requise'}</span>`
				: isTech
					? '<span class="badge badge-free">0 € Local</span>'
					: '<span class="badge badge-free">Gratuit</span>'

		const typeLabel = TYPE_LABELS[tc.type] ?? tc.type
		const runtimeLabel = RUNTIME_LABELS[tc.runtime] ?? tc.runtime
		const autoLabel = AUTO_LABELS[tc.automation] ?? tc.automation

		return `
			<div class="tc-card ${isFocused ? 'is-focused' : ''}" data-tc-card="${esc(tc.id)}">
				<div class="tc-head">
					<div class="tc-title-wrap">
						<span class="badge">${esc(tc.id)}</span>
						<span class="badge ${prioCls}">${esc(isTech ? tc.priority : (PRIO_LABELS[tc.priority] ?? tc.priority))}</span>
						${costBadge}
						<span class="badge">${esc(typeLabel)}</span>
						${isTech || tc.runtime !== 'both' ? `<span class="badge">${esc(runtimeLabel)}</span>` : ''}
						${isTech ? `<span class="badge">${esc(autoLabel)}</span>` : ''}
						<span class="tc-title">${esc(tc.title)}</span>
					</div>
					<div style="display:flex;align-items:center;gap:6px">
						<div class="status-pills" role="group" aria-label="Statut ${esc(tc.id)}">
							${['todo', 'pass', 'fail', 'blocked', 'na']
								.map(
									(st) =>
										`<button type="button" class="st-btn ${res.status === st ? `active-${st}` : ''}" data-set-status="${st}" data-tc-id="${esc(tc.id)}">${STATUS_LABELS[st]}</button>`
								)
								.join('')}
						</div>
						${
							isTech
								? `<button type="button" class="btn btn-ghost" style="padding:3px 7px;font-size:11px" title="Éditer ce cas de test" data-edit-test='${esc(JSON.stringify({ pageId: ctx.page.id, smId: ctx.sm.id, toolId: ctx.tl.id, featureId: ctx.ft.id, testId: tc.id }))}'>
									Éditer
								</button>`
								: ''
						}
					</div>
				</div>

				<div class="tc-body">
					${
						isTech
							? `<div class="tc-meta-row">
								<span style="font-size:11px;color:var(--ds-text-muted)">Besoins liés :</span>
								${tc.needIds.map((nid) => `<span class="badge badge-p1">${esc(nid)}</span>`).join('')}
								${tc.automatedRef ? `<span class="code-chip">Ref auto : ${esc(tc.automatedRef)}</span>` : ''}
								${(tc.tags ?? []).map((t) => `<span class="badge">#${esc(t)}</span>`).join('')}
							</div>`
							: ''
					}

					<div class="precond-box">
						<strong>Avant de commencer :</strong> ${tc.preconditions.map((p) => esc(p)).join(' · ')}
					</div>

					<div class="steps-list">
						${tc.steps
							.map((st, idx) => {
								const checked = Boolean(res.steps?.[idx])
								return `
								<label class="step-row ${checked ? 'is-checked' : ''}">
									<input type="checkbox" class="step-check" data-step-tc="${esc(tc.id)}" data-step-idx="${idx}" ${checked ? 'checked' : ''} />
									<div>
										<span class="step-col-label">Étape ${idx + 1} · À faire</span>
										<span>${esc(st.action)}</span>
									</div>
									<div>
										<span class="step-col-label">Ce que vous devez voir</span>
										<span>${esc(st.expected)}</span>
									</div>
								</label>`
							})
							.join('')}
					</div>

					<div class="expected-banner">
						<strong>Pour valider ce test :</strong> ${esc(tc.expectedResult)}
					</div>

					${
						tc.edgeCases?.length
							? `<div class="edge-list"><strong>À surveiller aussi :</strong> ${tc.edgeCases.map((e) => `<span class="code-chip">${esc(e)}</span>`).join('')}</div>`
							: ''
					}

					<div class="evidence-box">
						<div>
							<textarea class="note-input" data-note-tc="${esc(tc.id)}" placeholder="${
								isTech
									? "Notes de recette, anomalie constatée, numéro de commit ou Ctrl+V pour coller une capture d'écran..."
									: "Décrivez ce qui s'est passé en cas de problème, ou faites Ctrl+V ici pour coller une capture d'écran..."
							}">${esc(res.note ?? '')}</textarea>
							${
								shots.length
									? `<div class="shot-tray">
										${shots
											.map(
												(sh) => `
											<div class="shot-thumb-wrap">
												<img class="shot-thumb" src="${esc(sh.dataUrl)}" alt="Preuve ${esc(tc.id)}" data-open-lightbox="${esc(sh.id)}" />
												<button type="button" class="shot-del" data-del-shot="${esc(sh.id)}" data-tc-id="${esc(tc.id)}" title="Retirer cette capture">×</button>
											</div>`
											)
											.join('')}
									</div>`
									: ''
							}
						</div>
						<div style="display:flex;flex-direction:column;gap:6px">
							<label class="btn" style="cursor:pointer;font-size:11px" title="Joindre une image PNG/JPG">
								+ Capture
								<input type="file" accept="image/*" hidden data-upload-shot="${esc(tc.id)}" />
							</label>
						</div>
					</div>
				</div>
			</div>
		`
	}

	// ---------- Render: View 2 — Requirements Traceability Matrix (RTM) ----------

	function renderRtmView() {
		const isTech = state.uiMode === 'tech'
		const { verdict, checks } = computeGlobalVerdict()
		const features = allFeatureEntries()

		const rows = []
		for (const fe of features) {
			for (const need of fe.ft.userNeeds) {
				const linkedTests = fe.ft.tests.filter((tc) => tc.needIds.includes(need.id))
				const matching = linkedTests.filter((tc) => matchesFilters({ ...fe, tc }))
				if (matching.length === 0) continue

				const statuses = linkedTests.map((tc) => getResult(tc.id).status)
				let consolidated = 'todo'
				if (statuses.includes('fail')) consolidated = 'fail'
				else if (statuses.includes('blocked')) consolidated = 'blocked'
				else if (statuses.length > 0 && statuses.every((s) => s === 'pass' || s === 'na'))
					consolidated = 'pass'

				rows.push({ ...fe, need, linkedTests, consolidated })
			}
		}

		const verdictTitle =
			verdict === 'go'
				? 'Tous les critères de validation sont au vert — prêt à livrer.'
				: verdict === 'nogo'
					? 'Des anomalies bloquantes (P0) doivent être corrigées avant livraison.'
					: 'Tests en cours — poursuivez la vérification avant le verdict final.'

		const verdictBadgeText =
			verdict === 'go'
				? isTech
					? 'GO ALPHA'
					: 'PRÊT'
				: verdict === 'nogo'
					? isTech
						? 'NO-GO'
						: 'BLOQUÉ'
					: 'EN COURS'

		const visibleChecks = isTech ? checks : checks.slice(0, 3)

		return `
			<section class="scope-card">
				<div class="scope-head">
					<div>
						<h1 class="scope-title">${isTech ? 'Matrice de Traçabilité (RTM) &amp; Portes Go / No-Go' : 'Bilan &amp; Avancement de la campagne'}</h1>
						<p class="scope-desc">${esc(verdictTitle)}</p>
					</div>
					<span class="go-pill is-${verdict}" style="cursor:default">${verdictBadgeText}</span>
				</div>
				<div class="gates-grid">
					${visibleChecks
						.map(
							(c) => `
						<div class="gate-card ${c.ok ? 'gate-ok' : c.warn ? 'gate-warn' : 'gate-fail'}">
							<strong style="font-size:12px">${c.ok ? '✔' : c.warn ? '◔' : '✖'} ${esc(c.label)}</strong>
							<span class="mono" style="font-size:11px;color:var(--ds-text-secondary)">${esc(c.detail)}</span>
						</div>`
						)
						.join('')}
				</div>
			</section>

			${
				isTech
					? `<section class="scope-card">
						<h2 style="margin:0;font-size:15px">Couverture en Direct du Codebase ImageLab</h2>
						<div class="kpi-grid">
							${Object.entries(BUNDLE.coverage)
								.map(
									([k, v]) => `
								<div class="kpi-box">
									<span class="kpi-label">${esc(COVERAGE_LABELS[k] ?? k)}</span>
									<span class="kpi-val ${v.missing.length === 0 ? 'pass' : 'fail'}">${v.covered}/${v.total}</span>
								</div>`
								)
								.join('')}
						</div>
					</section>`
					: ''
			}

			<div tabindex="0" role="region" aria-labelledby="rtm-caption" class="table-wrapper">
				<table class="rtm-table">
					<caption id="rtm-caption">${
						isTech
							? `Traçabilité Besoins Utilisateurs (BES-*) ↔ Tests Fonctionnels (TC-*) — ${rows.length} besoins affichés`
							: `Vue synthétique des ${rows.length} fonctionnalités à vérifier (cliquez une ligne pour ouvrir le test)`
					}</caption>
					<thead>
						<tr>
							${isTech ? '<th scope="col">ID Besoin</th>' : ''}
							<th scope="col">${isTech ? 'Page / Feature' : 'Fonctionnalité'}</th>
							<th scope="col">Besoin &amp; Profil utilisateur</th>
							${isTech ? '<th scope="col">Valeur</th>' : ''}
							<th scope="col">Tests</th>
							<th scope="col">Verdict</th>
						</tr>
					</thead>
					<tbody>
						${rows
							.map(
								(r) => `
							<tr data-jump-feature="${esc(r.ft.id)}" data-jump-page="${esc(r.page.id)}" data-jump-sm="${esc(r.sm.id)}" data-jump-tool="${esc(r.tl.id)}">
								${isTech ? `<th scope="row">${esc(r.need.id)}</th>` : ''}
								<td>
									<div class="${isTech ? 'mono' : ''}" style="font-size:10.5px;color:var(--ds-text-muted)">${esc(isTech ? `${r.page.id} › ${r.sm.id} › ${r.tl.id}` : `${r.page.name} › ${r.tl.name}`)}</div>
									${isTech ? `<strong>${esc(r.ft.id)}</strong> · ` : '<strong>'}${esc(r.ft.name)}${isTech ? '' : '</strong>'}
								</td>
								<td>
									<span class="badge" title="Profil utilisateur" style="margin-bottom:3px">${esc(r.need.persona)}</span>
									<div>${esc(r.need.story)}</div>
								</td>
								${isTech ? `<td><span class="badge ${r.need.businessValue === 'critique' ? 'badge-p0' : 'badge-p1'}">${esc(r.need.businessValue)}</span></td>` : ''}
								<td>
									<div style="display:flex;flex-wrap:wrap;gap:4px">
										${r.linkedTests
											.map((tc) => {
												const st = getResult(tc.id).status
												const cls =
													st === 'pass'
														? 'badge-free'
														: st === 'fail'
															? 'badge-p0'
															: st === 'blocked'
																? 'badge-byok'
																: ''
												return `<span class="badge ${cls}">${esc(tc.id)} (${STATUS_LABELS[st]})</span>`
											})
											.join('')}
									</div>
								</td>
								<td>
									<span class="badge ${
										r.consolidated === 'pass'
											? 'badge-free'
											: r.consolidated === 'fail'
												? 'badge-p0'
												: r.consolidated === 'blocked'
													? 'badge-byok'
													: ''
									}">${STATUS_LABELS[r.consolidated]}</span>
								</td>
							</tr>`
							)
							.join('')}
					</tbody>
				</table>
			</div>
		`
	}

	// ---------- Render: View 3 — Authoring & JSON Template Studio ----------

	function getSelectedJsonContent() {
		if (state.editorTarget === 'template') return JSON.stringify(BUNDLE.template, null, '\t')
		if (state.editorTarget === 'schema') return JSON.stringify(BUNDLE.schema, null, '\t')
		if (state.editorTarget === 'bundle') return JSON.stringify(state.pages, null, '\t')
		const pg = state.pages.find((p) => p.id === state.editorTarget) ?? state.pages[0]
		const { file: _omit, ...pageObj } = pg
		return JSON.stringify(
			{
				$schema: '../schema/recette.schema.json',
				schemaVersion: '1.0.0',
				page: pageObj
			},
			null,
			'\t'
		)
	}

	function renderEditorView() {
		const pageOptions = state.pages
			.map(
				(p) =>
					`<option value="${esc(p.id)}" ${state.editorTarget === p.id ? 'selected' : ''}>${esc(p.id)} — ${esc(p.file ?? `${p.id}.json`)} (${esc(p.name)})</option>`
			)
			.join('')

		return `
			<section class="scope-card">
				<div class="scope-head">
					<div>
						<h1 class="scope-title">Éditeur de Structure 4 Niveaux &amp; Template JSON</h1>
						<p class="scope-desc">Ajoutez ou modifiez vos Grandes Pages, Sous-modules, Outils, Features, Besoins (BES-*) et Tests (TC-*) puis téléchargez le JSON exact prêt à committer dans <code class="mono">.agent/skills/recette-qa/data/</code>.</p>
					</div>
					${
						state.hasCustomPages
							? '<button type="button" id="btn-reset-custom-pages" class="btn btn-danger">Revenir au jeu intégré</button>'
							: ''
					}
				</div>
				<div style="display:flex;flex-wrap:wrap;gap:8px">
					<button type="button" class="btn btn-primary" data-open-author='{"kind":"page"}'>+ Grande Page (P*)</button>
					<button type="button" class="btn btn-soft" data-open-author='{"kind":"sm"}'>+ Sous-module (SM-*)</button>
					<button type="button" class="btn btn-soft" data-open-author='{"kind":"tool"}'>+ Outil (TL-*)</button>
					<button type="button" class="btn btn-soft" data-open-author='{"kind":"feature"}'>+ Feature + Besoin + Test</button>
					<button type="button" class="btn btn-soft" data-open-author='{"kind":"test"}'>+ Cas de Test (TC-*)</button>
				</div>
			</section>

			<div class="panel-card">
				<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px">
					<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
						<label for="json-source-select" style="font-weight:700;font-size:12px">Fichier JSON :</label>
						<select id="json-source-select" class="filter-select">
							${pageOptions}
							<option value="template" ${state.editorTarget === 'template' ? 'selected' : ''}>Template vierge (template.example.json)</option>
							<option value="schema" ${state.editorTarget === 'schema' ? 'selected' : ''}>Schéma JSON Schema 2020-12 (recette.schema.json)</option>
							<option value="bundle" ${state.editorTarget === 'bundle' ? 'selected' : ''}>Toutes les pages (Bundle JSON complet)</option>
						</select>
					</div>
					<div style="display:flex;gap:8px;flex-wrap:wrap">
						<button type="button" id="btn-copy-json" class="btn">Copier JSON</button>
						<button type="button" id="btn-download-json" class="btn btn-primary">Télécharger .json</button>
						<button type="button" id="btn-apply-json" class="btn btn-soft">Appliquer l'édition JSON</button>
						<label class="btn" style="cursor:pointer">
							Importer .json
							<input type="file" id="input-import-json" accept="application/json,.json" hidden />
						</label>
					</div>
				</div>
				<textarea id="json-editor-area" class="json-viewer" spellcheck="false">${esc(getSelectedJsonContent())}</textarea>
			</div>
		`
	}

	// ---------- Render: View 4 — Campaigns & Exports ----------

	function renderCampaignsView() {
		const cmp = activeCampaign()
		const all = allTestEntries()
		const s = computeStats(all)

		return `
			<section class="scope-card">
				<div class="scope-head">
					<div>
						<h1 class="scope-title">Campagnes de Recette &amp; Exports Rapports</h1>
						<p class="scope-desc">Pilotez plusieurs passes de qualification (Pass 1, Pass 2 régression), conservez vos métadonnées OS/DPI/Runtime et exportez des rapports Markdown, JSON, CSV ou imprimables PDF.</p>
					</div>
					<div style="display:flex;gap:8px;flex-wrap:wrap">
						<button type="button" id="btn-new-campaign" class="btn btn-primary">+ Nouvelle Campagne</button>
						<button type="button" id="btn-clone-failed" class="btn btn-soft">Pass Régression (Fail/Bloqués)</button>
					</div>
				</div>
			</section>

			<div class="two-col">
				<div class="panel-card">
					<h2>Métadonnées de la campagne active</h2>
					<div class="form-grid">
						<div class="field">
							<label for="cmp-name">Nom de la campagne</label>
							<input id="cmp-name" value="${esc(cmp.name)}" />
						</div>
						<div class="field">
							<label for="cmp-tester">Testeur / Auteur</label>
							<input id="cmp-tester" value="${esc(cmp.tester)}" />
						</div>
						<div class="field">
							<label for="cmp-version">Version / Commit</label>
							<input id="cmp-version" value="${esc(cmp.version)}" />
						</div>
						<div class="field">
							<label for="cmp-os">Système &amp; Zoom d'écran</label>
							<input id="cmp-os" value="${esc(cmp.osDpi)}" />
						</div>
						<div class="field">
							<label for="cmp-runtime">Version testée (Bureau / Navigateur)</label>
							<input id="cmp-runtime" value="${esc(cmp.runtime)}" />
						</div>
						<div class="field">
							<label for="cmp-date">Date</label>
							<input id="cmp-date" type="date" value="${esc(cmp.createdAt)}" />
						</div>
					</div>
					<div style="display:flex;gap:8px;justify-content:space-between;align-items:center;margin-top:4px">
						<button type="button" id="btn-save-cmp-meta" class="btn btn-primary">Enregistrer métadonnées</button>
						${
							state.campaigns.length > 1
								? '<button type="button" id="btn-delete-cmp" class="btn btn-danger">Supprimer cette campagne</button>'
								: ''
						}
					</div>
				</div>

				<div class="panel-card">
					<h2>Exports &amp; Sauvegarde Campagne</h2>
					<div class="kpi-grid">
						<div class="kpi-box"><span class="kpi-label">Exécutés</span><span class="kpi-val accent">${s.total - s.todo}/${s.total}</span></div>
						<div class="kpi-box"><span class="kpi-label">Anomalies (Fail)</span><span class="kpi-val fail">${s.fail}</span></div>
						<div class="kpi-box"><span class="kpi-label">Bloqués</span><span class="kpi-val blocked">${s.blocked}</span></div>
					</div>
					<div style="display:flex;flex-wrap:wrap;gap:8px">
						<button type="button" id="btn-export-md" class="btn btn-primary" title="Fichier prêt à renvoyer à l'équipe technique (inclut automatiquement les références de code)">Rapport d'anomalies (.md)</button>
						<button type="button" id="btn-export-cmp-json" class="btn">Sauvegarder Campagne (.json)</button>
						<button type="button" id="btn-export-csv" class="btn">Exporter Tableau (.csv)</button>
						<button type="button" id="btn-print-report" class="btn">Imprimer / PDF</button>
						<label class="btn btn-soft" style="cursor:pointer">
							Importer Campagne (.json)
							<input type="file" id="input-import-cmp" accept="application/json,.json" hidden />
						</label>
					</div>
				</div>
			</div>

			<div class="panel-card">
				<h2>Historique des campagnes (${state.campaigns.length})</h2>
				<div style="display:flex;flex-direction:column;gap:8px">
					${state.campaigns
						.map((c) => {
							const isAct = c.id === state.activeCampaignId
							const results = Object.values(c.results ?? {})
							const pass = results.filter((r) => r.status === 'pass').length
							const fail = results.filter((r) => r.status === 'fail').length
							const blk = results.filter((r) => r.status === 'blocked').length
							return `
							<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:6px;background:var(--ds-panel);border:1px solid ${isAct ? 'var(--ds-border-strong)' : 'var(--ds-border-subtle)'}">
								<div>
									<strong>${esc(c.name)}</strong> ${isAct ? '<span class="badge badge-p1">Active</span>' : ''}
									<div style="font-size:11.5px;color:var(--ds-text-secondary)">${esc(c.tester)} · ${esc(c.version)} · ${esc(c.osDpi)} · ${esc(c.createdAt)}</div>
								</div>
								<div style="display:flex;align-items:center;gap:6px">
									<span class="badge badge-free">Pass ${pass}</span>
									<span class="badge badge-p0">Fail ${fail}</span>
									<span class="badge badge-byok">Bloqué ${blk}</span>
									${!isAct ? `<button type="button" class="btn" data-activate-cmp="${esc(c.id)}">Activer</button>` : ''}
								</div>
							</div>`
						})
						.join('')}
				</div>
			</div>
		`
	}

	// ---------- Main Render ----------

	function render() {
		renderHeader()
		if (state.view === 'exec') renderSidebar()
		const stage = document.getElementById('stage-inner')
		if (state.view === 'exec') stage.innerHTML = renderExecutionView()
		else if (state.view === 'rtm') stage.innerHTML = renderRtmView()
		else if (state.view === 'editor') stage.innerHTML = renderEditorView()
		else stage.innerHTML = renderCampaignsView()
	}

	// ---------- Authoring Modal Dialog (Add/Edit All 4 Levels) ----------

	let activeAuthorCtx = null

	function nextNumericId(prefix, existingIds, pad = 0) {
		let max = 0
		for (const id of existingIds) {
			const m = id.match(/(\d+)$/)
			if (m) max = Math.max(max, Number(m[1]))
		}
		const n = String(max + 1)
		return `${prefix}${pad ? n.padStart(pad, '0') : n}`
	}

	function openAuthorModal(ctx) {
		activeAuthorCtx = ctx
		const dialog = document.getElementById('author-dialog')
		const title = document.getElementById('author-dialog-title')
		const body = document.getElementById('author-dialog-body')

		const pageOpts = state.pages
			.map(
				(p) =>
					`<option value="${esc(p.id)}" ${p.id === ctx.pageId ? 'selected' : ''}>${esc(p.id)} — ${esc(p.name)}</option>`
			)
			.join('')

		if (ctx.kind === 'page') {
			const nextId = nextNumericId(
				'P',
				state.pages.map((p) => p.id)
			)
			title.textContent = 'Nouvelle Grande Page'
			body.innerHTML = `
				<div class="form-grid">
					<div class="field"><label>ID Page</label><input name="id" required value="${esc(nextId)}" pattern="^P[0-9]+$" autofocus /></div>
					<div class="field"><label>Workspace</label>
						<select name="workspace"><option value="compose">compose</option><option value="vector">vector</option><option value="generate">generate</option><option value="shoot">shoot</option><option value="shell">shell</option><option value="transverse">transverse</option></select>
					</div>
				</div>
				<div class="field"><label>Nom de la Grande Page</label><input name="name" required placeholder="Ex: Compose : Impression & Prépresse" /></div>
				<div class="field"><label>Résumé</label><textarea name="summary" required rows="3" placeholder="Périmètre fonctionnel couvert par cette page..."></textarea></div>
			`
		} else if (ctx.kind === 'sm') {
			const pg = state.pages.find((p) => p.id === ctx.pageId) ?? state.pages[0]
			const nextId = nextNumericId(
				`SM-${pg.order}.`,
				pg.subModules.map((s) => s.id)
			)
			title.textContent = 'Nouveau Sous-module'
			body.innerHTML = `
				<div class="form-grid">
					<div class="field"><label>Grande Page parente</label><select name="pageId">${pageOpts}</select></div>
					<div class="field"><label>ID Sous-module</label><input name="id" required value="${esc(nextId)}" pattern="^SM-[0-9]+\\.[0-9]+$" autofocus /></div>
				</div>
				<div class="field"><label>Nom du Sous-module</label><input name="name" required placeholder="Ex: Gestion profils ICC" /></div>
				<div class="field"><label>Description</label><textarea name="description" required rows="2"></textarea></div>
			`
		} else if (ctx.kind === 'tool') {
			const allSms = state.pages.flatMap((p) => p.subModules.map((s) => ({ page: p, sm: s })))
			const selSm = allSms.find((x) => x.sm.id === ctx.smId) ?? allSms[0]
			const nextId = nextNumericId(
				`TL-${selSm.sm.id.replace('SM-', '')}.`,
				selSm.sm.tools.map((t) => t.id)
			)
			title.textContent = 'Nouvel Outil'
			body.innerHTML = `
				<div class="form-grid">
					<div class="field"><label>Sous-module parent</label>
						<select name="smId">${allSms.map((x) => `<option value="${esc(x.sm.id)}" ${x.sm.id === selSm.sm.id ? 'selected' : ''}>${esc(x.page.id)} › ${esc(x.sm.id)} ${esc(x.sm.name)}</option>`).join('')}</select>
					</div>
					<div class="field"><label>ID Outil</label><input name="id" required value="${esc(nextId)}" pattern="^TL-[0-9]+\\.[0-9]+\\.[0-9]+$" autofocus /></div>
				</div>
				<div class="form-grid">
					<div class="field"><label>Nom de l'outil</label><input name="name" required placeholder="Ex: Outil Pipette CMJN" /></div>
					<div class="field"><label>Raccourci (optionnel)</label><input name="hotkey" placeholder="Ex: I" /></div>
				</div>
				<div class="field"><label>Description</label><textarea name="description" required rows="2"></textarea></div>
			`
		} else if (ctx.kind === 'feature') {
			const allTools = state.pages.flatMap((p) =>
				p.subModules.flatMap((s) => s.tools.map((t) => ({ page: p, sm: s, tl: t })))
			)
			const selTl = allTools.find((x) => x.tl.id === ctx.toolId) ?? allTools[0]
			const nextFt = nextNumericId(
				`FT-${selTl.tl.id.replace('TL-', '')}.`,
				selTl.tl.features.map((f) => f.id)
			)
			const allBesIds = allFeatureEntries().flatMap((e) => e.ft.userNeeds.map((n) => n.id))
			const allTcIds = allTestEntries().map((e) => e.tc.id)
			const nextBes = nextNumericId(
				`BES-${selTl.page.id}-`,
				allBesIds.filter((i) => i.startsWith(`BES-${selTl.page.id}-`)),
				3
			)
			const nextTc = nextNumericId(
				`TC-${selTl.page.id}-`,
				allTcIds.filter((i) => i.startsWith(`TC-${selTl.page.id}-`)),
				3
			)

			title.textContent = 'Nouvelle Feature (+ Besoin & Test initial)'
			body.innerHTML = `
				<div class="form-grid">
					<div class="field"><label>Outil parent</label>
						<select name="toolId">${allTools.map((x) => `<option value="${esc(x.tl.id)}" ${x.tl.id === selTl.tl.id ? 'selected' : ''}>${esc(x.page.id)} › ${esc(x.tl.id)} ${esc(x.tl.name)}</option>`).join('')}</select>
					</div>
					<div class="field"><label>ID Feature</label><input name="ftId" required value="${esc(nextFt)}" autofocus /></div>
				</div>
				<div class="form-grid">
					<div class="field"><label>Nom de la Feature</label><input name="ftName" required /></div>
					<div class="field"><label>Fichier source (src/...)</label><input name="sourceFile" required value="src/store/studioStore.ts" /></div>
				</div>
				<div class="field"><label>Résumé Feature</label><input name="ftSummary" required /></div>
				<hr style="border:0;border-top:1px solid var(--ds-border-subtle);width:100%" />
				<div class="form-grid">
					<div class="field"><label>ID Besoin</label><input name="besId" required value="${esc(nextBes)}" /></div>
					<div class="field"><label>Profil utilisateur</label><input name="persona" required value="Créateur ImageLab" /></div>
					<div class="field"><label>Valeur métier</label><select name="businessValue"><option value="critique">critique</option><option value="haute">haute</option><option value="moyenne">moyenne</option></select></div>
				</div>
				<div class="field"><label>User Story</label><input name="story" required placeholder="En tant que..., je veux..., afin de..." /></div>
				<div class="field"><label>Critères d'acceptation (1 par ligne)</label><textarea name="acs" required rows="2">AC1 : Comportement conforme sans erreur console.</textarea></div>
				<hr style="border:0;border-top:1px solid var(--ds-border-subtle);width:100%" />
				<div class="form-grid">
					<div class="field"><label>ID Test</label><input name="tcId" required value="${esc(nextTc)}" /></div>
					<div class="field"><label>Priorité</label><select name="priority"><option value="P0">P0</option><option value="P1" selected>P1</option><option value="P2">P2</option><option value="P3">P3</option></select></div>
					<div class="field"><label>Type</label><select name="type"><option value="nominal">nominal</option><option value="visuel">visuel</option><option value="e2e">e2e</option><option value="limite">limite</option><option value="erreur">erreur</option><option value="securite">securite</option></select></div>
				</div>
				<div class="field"><label>Titre du test</label><input name="tcTitle" required /></div>
				<div class="field"><label>Étapes (format: Action => Résultat attendu, 1 par ligne)</label><textarea name="steps" required rows="3">Exécuter l'action principale => Le résultat visuel attendu apparaît immédiatement.</textarea></div>
				<div class="field"><label>Résultat global attendu</label><input name="expectedResult" required /></div>
			`
		} else if (ctx.kind === 'test' || ctx.kind === 'edit-test') {
			const allFts = allFeatureEntries()
			const sel = allFts.find((x) => x.ft.id === ctx.featureId) ?? allFts[0]
			const existing =
				ctx.kind === 'edit-test' ? sel.ft.tests.find((t) => t.id === ctx.testId) : null
			const allTcIds = allTestEntries().map((e) => e.tc.id)
			const defaultTcId =
				existing?.id ??
				nextNumericId(
					`TC-${sel.page.id}-`,
					allTcIds.filter((i) => i.startsWith(`TC-${sel.page.id}-`)),
					3
				)
			const stepsText = existing
				? existing.steps.map((s) => `${s.action} => ${s.expected}`).join('\n')
				: "Ouvrir l'outil et exécuter le geste nominal => Le canvas se met à jour sans latence."

			title.textContent = existing ? `Modifier ${existing.id}` : 'Nouveau Cas de Test (TC-*)'
			body.innerHTML = `
				<div class="form-grid">
					<div class="field"><label>Feature parente</label>
						<select name="featureId" ${existing ? 'disabled' : ''}>${allFts.map((x) => `<option value="${esc(x.ft.id)}" ${x.ft.id === sel.ft.id ? 'selected' : ''}>${esc(x.ft.id)} · ${esc(x.ft.name)}</option>`).join('')}</select>
					</div>
					<div class="field"><label>ID Test</label><input name="id" required value="${esc(defaultTcId)}" ${existing ? 'readonly' : 'autofocus'} /></div>
				</div>
				<div class="field"><label>Titre du test</label><input name="title" required value="${esc(existing?.title ?? '')}" /></div>
				<div class="form-grid">
					<div class="field"><label>Priorité</label>
						<select name="priority">${['P0', 'P1', 'P2', 'P3'].map((p) => `<option value="${p}" ${(existing?.priority ?? 'P1') === p ? 'selected' : ''}>${p}</option>`).join('')}</select>
					</div>
					<div class="field"><label>Type</label>
						<select name="type">${['nominal', 'visuel', 'e2e', 'limite', 'erreur', 'undo-redo', 'persistance', 'a11y-clavier', 'perf-gpu', 'securite', 'interop'].map((t) => `<option value="${t}" ${(existing?.type ?? 'nominal') === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
					</div>
					<div class="field"><label>Coût</label>
						<select name="cost"><option value="free" ${(existing?.cost ?? 'free') === 'free' ? 'selected' : ''}>0 € Local</option><option value="byok" ${existing?.cost === 'byok' ? 'selected' : ''}>BYOK API</option></select>
					</div>
					<div class="field"><label>Runtime</label>
						<select name="runtime"><option value="both" ${(existing?.runtime ?? 'both') === 'both' ? 'selected' : ''}>Web + Tauri</option><option value="tauri" ${existing?.runtime === 'tauri' ? 'selected' : ''}>Tauri</option><option value="web" ${existing?.runtime === 'web' ? 'selected' : ''}>Web</option></select>
					</div>
				</div>
				<div class="field"><label>Prérequis (1 par ligne)</label><textarea name="preconditions" required rows="2">${esc((existing?.preconditions ?? ['Document ouvert dans ImageLab.']).join('\n'))}</textarea></div>
				<div class="field"><label>Étapes (Action => Résultat attendu, 1 par ligne)</label><textarea name="steps" required rows="4">${esc(stepsText)}</textarea></div>
				<div class="field"><label>Critère global de succès</label><input name="expectedResult" required value="${esc(existing?.expectedResult ?? '')}" /></div>
				<div class="field"><label>Cas limites (optionnel, 1 par ligne)</label><textarea name="edgeCases" rows="2">${esc((existing?.edgeCases ?? []).join('\n'))}</textarea></div>
			`
		}

		dialog.returnValue = ''
		dialog.showModal()
	}

	function parseStepsLines(text) {
		return text
			.split(/\r?\n/)
			.map((l) => l.trim())
			.filter(Boolean)
			.map((line) => {
				const parts = line.split('=>')
				return {
					action: (parts[0] ?? line).trim(),
					expected: (parts[1] ?? 'Comportement conforme sans erreur.').trim()
				}
			})
	}

	function handleAuthorSubmit(form) {
		const fd = new FormData(form)
		const ctx = activeAuthorCtx
		if (!ctx) return

		if (ctx.kind === 'page') {
			const id = String(fd.get('id')).trim()
			state.pages.push({
				file: `${String(state.pages.length + 1).padStart(2, '0')}-custom.json`,
				id,
				order: state.pages.length + 1,
				name: String(fd.get('name')).trim(),
				workspace: String(fd.get('workspace')),
				summary: String(fd.get('summary')).trim(),
				subModules: []
			})
			state.openNodes.add(id)
			state.scope = { level: 'page', id }
			showToast(`Grande Page ${id} ajoutée.`)
		} else if (ctx.kind === 'sm') {
			const pg = state.pages.find((p) => p.id === fd.get('pageId'))
			const id = String(fd.get('id')).trim()
			pg?.subModules.push({
				id,
				name: String(fd.get('name')).trim(),
				description: String(fd.get('description')).trim(),
				tools: []
			})
			state.openNodes.add(pg.id)
			state.openNodes.add(id)
			state.scope = { level: 'sm', id }
			showToast(`Sous-module ${id} ajouté.`)
		} else if (ctx.kind === 'tool') {
			const smId = String(fd.get('smId'))
			const id = String(fd.get('id')).trim()
			for (const p of state.pages) {
				const sm = p.subModules.find((s) => s.id === smId)
				if (sm) {
					sm.tools.push({
						id,
						name: String(fd.get('name')).trim(),
						hotkey: String(fd.get('hotkey') || '').trim() || undefined,
						description: String(fd.get('description')).trim(),
						features: []
					})
					state.openNodes.add(p.id)
					state.openNodes.add(sm.id)
					state.openNodes.add(id)
					state.scope = { level: 'tool', id }
					break
				}
			}
			showToast(`Outil ${id} ajouté.`)
		} else if (ctx.kind === 'feature') {
			const toolId = String(fd.get('toolId'))
			const ftId = String(fd.get('ftId')).trim()
			const besId = String(fd.get('besId')).trim()
			for (const p of state.pages) {
				for (const sm of p.subModules) {
					const tl = sm.tools.find((t) => t.id === toolId)
					if (tl) {
						tl.features.push({
							id: ftId,
							name: String(fd.get('ftName')).trim(),
							summary: String(fd.get('ftSummary')).trim(),
							status: 'stable',
							sourceFiles: [String(fd.get('sourceFile')).trim()],
							userNeeds: [
								{
									id: besId,
									persona: String(fd.get('persona')).trim(),
									story: String(fd.get('story')).trim(),
									businessValue: String(fd.get('businessValue')),
									acceptanceCriteria: String(fd.get('acs'))
										.split(/\r?\n/)
										.map((s) => s.trim())
										.filter(Boolean)
								}
							],
							tests: [
								{
									id: String(fd.get('tcId')).trim(),
									title: String(fd.get('tcTitle')).trim(),
									needIds: [besId],
									type: String(fd.get('type')),
									priority: String(fd.get('priority')),
									cost: 'free',
									runtime: 'both',
									automation: 'manual',
									preconditions: ['ImageLab ouvert.'],
									steps: parseStepsLines(String(fd.get('steps'))),
									expectedResult: String(fd.get('expectedResult')).trim()
								}
							]
						})
						state.openNodes.add(p.id)
						state.openNodes.add(sm.id)
						state.openNodes.add(tl.id)
						state.scope = { level: 'feature', id: ftId }
					}
				}
			}
			showToast(`Feature ${ftId} ajoutée.`)
		} else if (ctx.kind === 'test' || ctx.kind === 'edit-test') {
			const featureId = ctx.kind === 'edit-test' ? ctx.featureId : String(fd.get('featureId'))
			const found = allFeatureEntries().find((e) => e.ft.id === featureId)
			if (found) {
				const payload = {
					id: String(fd.get('id')).trim(),
					title: String(fd.get('title')).trim(),
					needIds: [found.ft.userNeeds[0]?.id ?? `BES-${found.page.id}-001`],
					type: String(fd.get('type')),
					priority: String(fd.get('priority')),
					cost: String(fd.get('cost')),
					runtime: String(fd.get('runtime')),
					automation: 'manual',
					preconditions: String(fd.get('preconditions'))
						.split(/\r?\n/)
						.map((s) => s.trim())
						.filter(Boolean),
					steps: parseStepsLines(String(fd.get('steps'))),
					expectedResult: String(fd.get('expectedResult')).trim(),
					edgeCases: String(fd.get('edgeCases') || '')
						.split(/\r?\n/)
						.map((s) => s.trim())
						.filter(Boolean)
				}
				if (ctx.kind === 'edit-test') {
					const idx = found.ft.tests.findIndex((t) => t.id === ctx.testId)
					if (idx >= 0) found.ft.tests[idx] = { ...found.ft.tests[idx], ...payload }
					showToast(`Test ${payload.id} mis à jour.`)
				} else {
					found.ft.tests.push(payload)
					showToast(`Test ${payload.id} ajouté.`)
				}
			}
		}

		persistPages()
		render()
	}

	// ---------- Exports (Markdown Bug Report, JSON, CSV) ----------

	function downloadBlob(filename, content, mime) {
		const blob = new Blob([content], { type: mime })
		const url = URL.createObjectURL(blob)
		const a = document.createElement('a')
		a.href = url
		a.download = filename
		document.body.appendChild(a)
		a.click()
		a.remove()
		setTimeout(() => URL.revokeObjectURL(url), 1000)
	}

	function exportMarkdownReport() {
		const cmp = activeCampaign()
		const all = allTestEntries()
		const { verdict, stats } = computeGlobalVerdict()
		const anomalies = all.filter(({ tc }) => {
			const st = getResult(tc.id).status
			return st === 'fail' || st === 'blocked'
		})

		const lines = [
			`# Rapport de Recette QA — ImageLab (${cmp.version})`,
			'',
			`- **Campagne :** ${cmp.name}`,
			`- **Testeur :** ${cmp.tester}`,
			`- **Environnement :** ${cmp.osDpi} · ${cmp.runtime}`,
			`- **Date :** ${cmp.createdAt}`,
			`- **Verdict Go/No-Go :** **${verdict.toUpperCase()}**`,
			`- **Synthèse :** ${stats.pass} Pass · ${stats.fail} Fail · ${stats.blocked} Bloqué · ${stats.na} N/A · ${stats.todo} À tester (sur ${stats.total} tests)`,
			`- **Porte P0 :** ${stats.p0Pass}/${stats.p0Total} validés, ${stats.p0Fail} échec(s) bloquant(s)`,
			'',
			`## Anomalies & Blocages (${anomalies.length})`,
			''
		]

		if (anomalies.length === 0) {
			lines.push('_Aucune anomalie Fail ou Bloquée enregistrée dans cette campagne._')
		} else {
			for (const { page, sm, tl, ft, tc } of anomalies) {
				const res = getResult(tc.id)
				lines.push(`### [${res.status.toUpperCase()} · ${tc.priority}] ${tc.id} — ${tc.title}`)
				lines.push(`- **Chemin :** \`${page.id} › ${sm.id} › ${tl.id} › ${ft.id}\` (${ft.name})`)
				lines.push(`- **Besoins impactés :** ${tc.needIds.join(', ')}`)
				lines.push(`- **Fichiers sources :** ${ft.sourceFiles.map((s) => `\`${s}\``).join(', ')}`)
				lines.push(`- **Notes constatées :** ${res.note?.trim() || '_Aucune note saisie_'}`)
				lines.push(`- **Résultat attendu :** ${tc.expectedResult}`)
				lines.push('')
			}
		}

		const slug = cmp.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
		downloadBlob(`recette-anomalies-${slug}.md`, lines.join('\n'), 'text/markdown;charset=utf-8')
		showToast('Rapport Markdown d’anomalies téléchargé.')
	}

	function exportCsvReport() {
		const all = allTestEntries()
		const header = [
			'Page',
			'SousModule',
			'Outil',
			'Feature',
			'Besoins',
			'TestID',
			'Titre',
			'Priorite',
			'Type',
			'Cout',
			'Runtime',
			'Statut',
			'Notes'
		]
		const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
		const rows = [header.join(',')]
		for (const { page, sm, tl, ft, tc } of all) {
			const res = getResult(tc.id)
			rows.push(
				[
					`${page.id} ${page.name}`,
					`${sm.id} ${sm.name}`,
					`${tl.id} ${tl.name}`,
					`${ft.id} ${ft.name}`,
					tc.needIds.join(' '),
					tc.id,
					tc.title,
					tc.priority,
					tc.type,
					tc.cost,
					tc.runtime,
					STATUS_LABELS[res.status],
					res.note ?? ''
				]
					.map(csvEsc)
					.join(',')
			)
		}
		downloadBlob('imagelab-recette-qa.csv', `\uFEFF${rows.join('\r\n')}`, 'text/csv;charset=utf-8')
		showToast('Tableau CSV exporté.')
	}

	// ---------- Image Evidence Attachment (Paste / File Upload) ----------

	function readFileAsCompressedDataUrl(file) {
		return new Promise((resolve, reject) => {
			const reader = new FileReader()
			reader.onerror = () => reject(new Error('Lecture impossible'))
			reader.onload = () => {
				const img = new Image()
				img.onload = () => {
					const maxW = 1400
					const scale = img.width > maxW ? maxW / img.width : 1
					const w = Math.round(img.width * scale)
					const h = Math.round(img.height * scale)
					const canvas = document.createElement('canvas')
					canvas.width = w
					canvas.height = h
					canvas.getContext('2d').drawImage(img, 0, 0, w, h)
					resolve(canvas.toDataURL('image/webp', 0.85))
				}
				img.onerror = () => resolve(String(reader.result))
				img.src = String(reader.result)
			}
			reader.readAsDataURL(file)
		})
	}

	async function attachImageToTest(tcId, file) {
		try {
			const dataUrl = await readFileAsCompressedDataUrl(file)
			const shotId = `shot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
			await putShot({ id: shotId, tcId, dataUrl, createdAt: new Date().toISOString() })
			const res = getResult(tcId)
			updateResult(tcId, { shotIds: [...(res.shotIds ?? []), shotId] })
			render()
			showToast(`Capture jointe à ${tcId}.`)
		} catch {
			showToast('Impossible de charger cette capture.')
		}
	}

	// ---------- Event Delegation ----------

	function bindEvents() {
		// Native dialog fallback for closedby="any" + returnValue cleanup
		document.querySelectorAll('dialog').forEach((dlg) => {
			dlg.addEventListener('close', () => {
				dlg.returnValue = ''
			})
			if (!('closedBy' in HTMLDialogElement.prototype)) {
				dlg.addEventListener('click', (ev) => {
					if (ev.target === dlg) dlg.close()
				})
			}
		})

		document.getElementById('author-form').addEventListener('submit', (ev) => {
			ev.preventDefault()
			handleAuthorSubmit(ev.currentTarget)
			document.getElementById('author-dialog').close('save')
		})

		// Global click delegation
		document.addEventListener('click', async (ev) => {
			const target = ev.target

			const closeId = target.closest('[data-close-dialog]')?.dataset.closeDialog
			if (closeId) {
				document.getElementById(closeId)?.close()
				return
			}

			const viewBtn = target.closest('[data-view]')
			if (viewBtn) {
				state.view = viewBtn.dataset.view
				render()
				return
			}

			const schemeBtn = target.closest('[data-scheme]')
			if (schemeBtn) {
				applyColorScheme(schemeBtn.dataset.scheme)
				return
			}

			const modeBtn = target.closest('[data-ui-mode]')
			if (modeBtn) {
				applyUiMode(modeBtn.dataset.uiMode)
				render()
				showToast(
					state.uiMode === 'tech'
						? 'Mode Tech activé (fichiers sources, tests auto et éditeur JSON visibles).'
						: 'Mode Testeur activé (vue simplifiée en français courant).'
				)
				return
			}

			if (target.closest('#go-nogo-pill')) {
				state.view = 'rtm'
				render()
				return
			}

			if (target.closest('#btn-help')) {
				const dlg = document.getElementById('help-dialog')
				dlg.returnValue = ''
				dlg.showModal()
				return
			}

			if (target.closest('#btn-toggle-tree')) {
				const btn = document.getElementById('btn-toggle-tree')
				const expand = btn.getAttribute('aria-expanded') !== 'true'
				btn.setAttribute('aria-expanded', String(expand))
				btn.textContent = expand ? 'Tout replier' : 'Tout déplier'
				state.openNodes.clear()
				if (expand) {
					for (const p of state.pages) {
						state.openNodes.add(p.id)
						for (const sm of p.subModules) {
							state.openNodes.add(sm.id)
							for (const tl of sm.tools) state.openNodes.add(tl.id)
						}
					}
				}
				renderSidebar()
				return
			}

			// Scope selection from tree or breadcrumbs
			const scopeEl = target.closest('[data-scope-level]')
			if (scopeEl) {
				ev.stopPropagation()
				const level = scopeEl.dataset.scopeLevel
				const id = scopeEl.dataset.scopeId || null
				state.scope = { level, id }
				if (id) state.openNodes.add(id)
				state.view = 'exec'
				render()
				return
			}

			// Jump from RTM row to feature
			const jumpRow = target.closest('[data-jump-feature]')
			if (jumpRow) {
				state.openNodes.add(jumpRow.dataset.jumpPage)
				state.openNodes.add(jumpRow.dataset.jumpSm)
				state.openNodes.add(jumpRow.dataset.jumpTool)
				state.scope = { level: 'feature', id: jumpRow.dataset.jumpFeature }
				state.view = 'exec'
				render()
				return
			}

			// Set test status
			const stBtn = target.closest('[data-set-status]')
			if (stBtn) {
				const tcId = stBtn.dataset.tcId
				const status = stBtn.dataset.setStatus
				state.focusedTestId = tcId
				updateResult(tcId, { status })
				render()
				return
			}

			// Focus test card on click
			const tcCard = target.closest('[data-tc-card]')
			if (tcCard && !target.closest('button,input,textarea,select,label')) {
				state.focusedTestId = tcCard.dataset.tcCard
				document.querySelectorAll('[data-tc-card]').forEach((el) => {
					el.classList.toggle('is-focused', el.dataset.tcCard === state.focusedTestId)
				})
			}

			// Open author modal
			const authorTrigger = target.closest('[data-open-author]')
			if (authorTrigger) {
				openAuthorModal(JSON.parse(authorTrigger.dataset.openAuthor))
				return
			}

			const editTrigger = target.closest('[data-edit-test]')
			if (editTrigger) {
				openAuthorModal({ kind: 'edit-test', ...JSON.parse(editTrigger.dataset.editTest) })
				return
			}

			// Lightbox & delete screenshot
			const lb = target.closest('[data-open-lightbox]')
			if (lb) {
				const shot = shotCache.get(lb.dataset.openLightbox)
				if (shot) {
					document.getElementById('lightbox-img').src = shot.dataUrl
					document.getElementById('lightbox-title').textContent = `Preuve visuelle · ${shot.tcId}`
					document.getElementById('lightbox-dialog').showModal()
				}
				return
			}

			const delShot = target.closest('[data-del-shot]')
			if (delShot) {
				const shotId = delShot.dataset.delShot
				const tcId = delShot.dataset.tcId
				await removeShot(shotId)
				const res = getResult(tcId)
				updateResult(tcId, { shotIds: (res.shotIds ?? []).filter((id) => id !== shotId) })
				render()
				showToast('Capture retirée.')
				return
			}

			// Reset filters
			if (target.closest('#btn-reset-filters') || target.closest('#btn-empty-reset')) {
				state.filters = {
					q: '',
					status: 'all',
					priority: 'all',
					cost: 'all',
					runtime: 'all',
					type: 'all'
				}
				syncFilterControls()
				render()
				return
			}

			// Editor JSON actions
			if (target.closest('#btn-copy-json')) {
				const txt = document.getElementById('json-editor-area').value
				await navigator.clipboard?.writeText(txt)
				showToast('JSON copié dans le presse-papiers.')
				return
			}
			if (target.closest('#btn-download-json')) {
				const txt = document.getElementById('json-editor-area').value
				const pg = state.pages.find((p) => p.id === state.editorTarget)
				const fname =
					state.editorTarget === 'template'
						? 'template.example.json'
						: state.editorTarget === 'schema'
							? 'recette.schema.json'
							: state.editorTarget === 'bundle'
								? 'imagelab-recette-bundle.json'
								: (pg?.file ?? `${state.editorTarget}.json`)
				downloadBlob(fname, txt, 'application/json;charset=utf-8')
				showToast(`Téléchargé : ${fname}`)
				return
			}
			if (target.closest('#btn-apply-json')) {
				try {
					const parsed = JSON.parse(document.getElementById('json-editor-area').value)
					if (Array.isArray(parsed)) {
						state.pages = parsed
						persistPages()
						render()
						showToast('Bundle complet appliqué.')
					} else if (parsed?.page?.id) {
						const idx = state.pages.findIndex((p) => p.id === parsed.page.id)
						const nextPage = {
							file: state.pages[idx]?.file ?? `${parsed.page.id}.json`,
							...parsed.page
						}
						if (idx >= 0) state.pages[idx] = nextPage
						else state.pages.push(nextPage)
						persistPages()
						render()
						showToast(`Page ${parsed.page.id} mise à jour.`)
					} else {
						showToast('JSON valide mais structure attendue : { page } ou tableau de pages.')
					}
				} catch (err) {
					showToast(`Erreur JSON : ${err.message}`)
				}
				return
			}
			if (target.closest('#btn-reset-custom-pages')) {
				localStorage.removeItem(LS_CUSTOM_PAGES_KEY)
				state.pages = structuredClone(BUNDLE.pages)
				state.hasCustomPages = false
				render()
				showToast('Jeu de recette intégré restauré.')
				return
			}

			// Campaign actions
			if (target.closest('#btn-new-campaign')) {
				const nextNum = state.campaigns.length + 1
				const cmp = createDefaultCampaign(`Pass ${nextNum} — ${BUNDLE.manifest.targetRelease}`)
				state.campaigns.unshift(cmp)
				state.activeCampaignId = cmp.id
				persistState()
				render()
				showToast(`Campagne "${cmp.name}" créée.`)
				return
			}
			if (target.closest('#btn-clone-failed')) {
				const prev = activeCampaign()
				const cmp = createDefaultCampaign(`Régression (${prev.name})`)
				for (const { tc } of allTestEntries()) {
					const r = prev.results[tc.id]
					if (r?.status === 'pass' || r?.status === 'na') {
						cmp.results[tc.id] = structuredClone(r)
					} else if (r?.status === 'fail' || r?.status === 'blocked') {
						cmp.results[tc.id] = {
							status: 'todo',
							steps: [],
							note: `[Re-test depuis ${prev.name}] ${r.note ?? ''}`.trim(),
							shotIds: [],
							updatedAt: new Date().toISOString()
						}
					}
				}
				state.campaigns.unshift(cmp)
				state.activeCampaignId = cmp.id
				persistState()
				render()
				showToast('Campagne de régression créée (Pass conservés, Fail/Bloqués remis à tester).')
				return
			}
			if (target.closest('#btn-save-cmp-meta')) {
				const cmp = activeCampaign()
				cmp.name = document.getElementById('cmp-name').value.trim() || cmp.name
				cmp.tester = document.getElementById('cmp-tester').value.trim()
				cmp.version = document.getElementById('cmp-version').value.trim()
				cmp.osDpi = document.getElementById('cmp-os').value.trim()
				cmp.runtime = document.getElementById('cmp-runtime').value.trim()
				cmp.createdAt = document.getElementById('cmp-date').value
				persistState()
				render()
				showToast('Métadonnées enregistrées.')
				return
			}
			if (target.closest('#btn-delete-cmp')) {
				state.campaigns = state.campaigns.filter((c) => c.id !== state.activeCampaignId)
				state.activeCampaignId = state.campaigns[0].id
				persistState()
				render()
				showToast('Campagne supprimée.')
				return
			}
			const actCmp = target.closest('[data-activate-cmp]')
			if (actCmp) {
				state.activeCampaignId = actCmp.dataset.activateCmp
				persistState()
				render()
				showToast('Campagne activée.')
				return
			}
			if (target.closest('#btn-export-md')) return exportMarkdownReport()
			if (target.closest('#btn-export-csv')) return exportCsvReport()
			if (target.closest('#btn-print-report')) return window.print()
			if (target.closest('#btn-export-cmp-json')) {
				const cmp = activeCampaign()
				downloadBlob(
					`campagne-${cmp.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`,
					JSON.stringify(
						{ schemaVersion: '1.0.0', exportedAt: new Date().toISOString(), campaign: cmp },
						null,
						'\t'
					),
					'application/json;charset=utf-8'
				)
				showToast('Campagne JSON exportée.')
			}
		})

		// Track open <details> in tree
		document.getElementById('sidebar-tree').addEventListener(
			'toggle',
			(ev) => {
				const det = ev.target
				if (!(det instanceof HTMLDetailsElement)) return
				const id = det.dataset.nodeId
				if (!id) return
				if (det.open) state.openNodes.add(id)
				else state.openNodes.delete(id)
			},
			true
		)

		// Step checkboxes, file inputs & select controls
		document.addEventListener('change', async (ev) => {
			const el = ev.target
			if (el.matches('[data-step-tc]')) {
				const tcId = el.dataset.stepTc
				const idx = Number(el.dataset.stepIdx)
				const res = getResult(tcId)
				const steps = [...(res.steps ?? [])]
				steps[idx] = el.checked
				updateResult(tcId, { steps })
				el.closest('.step-row')?.classList.toggle('is-checked', el.checked)
				return
			}
			if (el.matches('[data-upload-shot]')) {
				const file = el.files?.[0]
				if (file) await attachImageToTest(el.dataset.uploadShot, file)
				el.value = ''
				return
			}
			if (el.id === 'campaign-quick-select') {
				state.activeCampaignId = el.value
				persistState()
				render()
				return
			}
			if (el.id === 'json-source-select') {
				state.editorTarget = el.value
				document.getElementById('json-editor-area').value = getSelectedJsonContent()
				return
			}
			if (el.id === 'input-import-json') {
				const file = el.files?.[0]
				if (!file) return
				const txt = await file.text()
				document.getElementById('json-editor-area').value = txt
				showToast('JSON chargé dans l’éditeur — cliquez « Appliquer » pour l’activer.')
				el.value = ''
				return
			}
			if (el.id === 'input-import-cmp') {
				const file = el.files?.[0]
				if (!file) return
				try {
					const parsed = JSON.parse(await file.text())
					const imported = parsed.campaign ?? parsed
					if (!imported?.results) throw new Error('Format de campagne invalide')
					imported.id = `cmp-${Date.now().toString(36)}`
					state.campaigns.unshift(imported)
					state.activeCampaignId = imported.id
					persistState()
					render()
					showToast(`Campagne "${imported.name}" importée.`)
				} catch (err) {
					showToast(`Import refusé : ${err.message}`)
				}
				el.value = ''
				return
			}
			if (el.id === 'f-status') state.filters.status = el.value
			if (el.id === 'f-priority') state.filters.priority = el.value
			if (el.id === 'f-cost') state.filters.cost = el.value
			if (el.id === 'f-runtime') state.filters.runtime = el.value
			if (el.id === 'f-type') state.filters.type = el.value
			if (el.id.startsWith('f-')) render()
		})

		// Search & Note live inputs
		let noteTimer = null
		document.addEventListener('input', (ev) => {
			const el = ev.target
			if (el.id === 'search-input') {
				state.filters.q = el.value
				render()
				return
			}
			if (el.matches('[data-note-tc]')) {
				const tcId = el.dataset.noteTc
				const val = el.value
				clearTimeout(noteTimer)
				noteTimer = setTimeout(() => updateResult(tcId, { note: val }), 180)
			}
		})

		// Direct screenshot Ctrl+V paste into any test note textarea
		document.addEventListener('paste', async (ev) => {
			const noteEl = ev.target?.closest?.('[data-note-tc]')
			if (!noteEl) return
			const items = [...(ev.clipboardData?.items ?? [])]
			const imgItem = items.find((i) => i.type.startsWith('image/'))
			if (!imgItem) return
			ev.preventDefault()
			const file = imgItem.getAsFile()
			if (file) await attachImageToTest(noteEl.dataset.noteTc, file)
		})

		// Keyboard power-user shortcuts
		document.addEventListener('keydown', (ev) => {
			if (ev.ctrlKey || ev.metaKey || ev.altKey) return
			const tag = document.activeElement?.tagName
			const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'

			if (ev.key === '/' && !typing) {
				ev.preventDefault()
				document.getElementById('search-input')?.focus()
				return
			}
			if (ev.key === '?' && !typing) {
				ev.preventDefault()
				document.getElementById('help-dialog')?.showModal()
				return
			}
			if (typing || state.view !== 'exec') return

			const cards = [...document.querySelectorAll('[data-tc-card]')]
			if (!cards.length) return
			const ids = cards.map((c) => c.dataset.tcCard)
			const curIdx = Math.max(0, ids.indexOf(state.focusedTestId))
			const key = ev.key.toLowerCase()

			if (key === 'j' || key === 'k') {
				ev.preventDefault()
				const nextIdx = key === 'j' ? Math.min(ids.length - 1, curIdx + 1) : Math.max(0, curIdx - 1)
				state.focusedTestId = ids[nextIdx]
				cards.forEach((c, i) => c.classList.toggle('is-focused', i === nextIdx))
				cards[nextIdx].scrollIntoView({ behavior: 'smooth', block: 'center' })
				return
			}
			const statusMap = { p: 'pass', f: 'fail', b: 'blocked', n: 'na', r: 'todo' }
			if (statusMap[key] && state.focusedTestId) {
				ev.preventDefault()
				updateResult(state.focusedTestId, { status: statusMap[key] })
				render()
			}
		})
	}

	function syncFilterControls() {
		document.getElementById('search-input').value = state.filters.q
		document.getElementById('f-status').value = state.filters.status
		document.getElementById('f-priority').value = state.filters.priority
		document.getElementById('f-cost').value = state.filters.cost
		document.getElementById('f-runtime').value = state.filters.runtime
		document.getElementById('f-type').value = state.filters.type
	}

	// ---------- Boot ----------

	function applyHashParams() {
		const raw = location.hash.replace(/^#/, '')
		if (!raw) return
		const params = new URLSearchParams(raw)
		const v = params.get('view')
		if (v && ['exec', 'rtm', 'editor', 'campaigns'].includes(v)) state.view = v
		const sc = params.get('scope')
		if (sc) {
			if (/^P\d+$/.test(sc)) {
				state.scope = { level: 'page', id: sc }
				state.openNodes.add(sc)
			} else if (/^SM-/.test(sc)) {
				state.scope = { level: 'sm', id: sc }
				state.openNodes.add(sc)
			} else if (/^TL-/.test(sc)) {
				state.scope = { level: 'tool', id: sc }
				state.openNodes.add(sc)
			} else if (/^FT-/.test(sc)) {
				state.scope = { level: 'feature', id: sc }
				const found = allFeatureEntries().find((e) => e.ft.id === sc)
				if (found) {
					state.openNodes.add(found.page.id)
					state.openNodes.add(found.sm.id)
					state.openNodes.add(found.tl.id)
				}
			}
		}
		const sch = params.get('scheme')
		if (sch === 'light' || sch === 'dark' || sch === 'light dark') {
			applyColorScheme(sch, false)
		}
		const md = params.get('mode')
		if (md === 'tester' || md === 'tech') {
			applyUiMode(md, false)
		}
	}

	function init() {
		const initialScheme = document.querySelector('meta[name="color-scheme"]')?.content || 'light'
		applyColorScheme(initialScheme, false)
		applyHashParams()
		bindEvents()
		render()
		loadAllShots().then(() => {
			if (shotCache.size > 0) render()
		})
	}

	init()
})()
