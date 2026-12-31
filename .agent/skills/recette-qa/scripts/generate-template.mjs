// ImageLab Recette QA — JSON Template Generator CLI (Schema 2.0.0)
// -----------------------------------------------------------------
// Usage:
//   node .agent/skills/recette-qa/scripts/generate-template.mjs feature <page> <sm> <tl> <ft> "<Titre>"
//   node .agent/skills/recette-qa/scripts/generate-template.mjs page <num> "<Nom Grande Page>" <plane>

import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PAGES_DIR = resolve(__dirname, '..', 'data', 'pages')
const pad2 = (n) => String(Number(n)).padStart(2, '0')
const args = process.argv.slice(2)
const mode = args[0]

if (mode === 'feature') {
	const [, p, sm, tl, ft, title = 'Nouvelle fonctionnalité'] = args
	if (!p || !sm || !tl || !ft) {
		console.error(
			'Usage: node generate-template.mjs feature <page> <sm> <tl> <ft> "<Titre de la feature>"'
		)
		process.exit(1)
	}
	const code = `${pad2(p)}.${pad2(sm)}.${pad2(tl)}.${pad2(ft)}`
	const reqId = `REQ-${code}`
	const skeleton = {
		id: `FT-${code}`,
		title,
		summary: 'Décrire en 1 à 2 phrases en français simple ce que fait cette fonctionnalité.',
		criticality: 'P1',
		environments: ['web', 'desktop-win', 'desktop-mac', 'desktop-linux'],
		personas: ['createur-polyvalent'],
		sourceFiles: ['src/components/studio/StudioRoot.tsx'],
		userNeeds: [
			{
				id: reqId,
				asA: 'Créateur ImageLab',
				iWant: 'pouvoir accomplir cette action facilement et sans perte',
				soThat: 'travailler avec précision dans mon projet',
				businessValue: 'elevee',
				category: 'fonctionnel',
				deliveryStatus: 'livre'
			}
		],
		acceptanceCriteria: [
			{
				id: `AC-${code}-01`,
				given: 'un document de travail est ouvert dans ImageLab',
				when: `l'utilisateur déclenche « ${title} »`,
				then: 'le résultat attendu apparaît immédiatement et survit à une sauvegarde .ilb'
			}
		],
		tests: [
			{
				id: `TC-${code}-01`,
				title: `Scénario nominal — ${title}`,
				requirementIds: [reqId],
				type: 'nominal',
				priority: 'P1',
				cost: 'free',
				automationStatus: 'manual',
				audience: 'testeur-qa',
				environments: ['web', 'desktop-win', 'desktop-mac', 'desktop-linux'],
				preconditions: ['ImageLab ouvert sur un document de test.'],
				steps: [
					{
						step: 1,
						action: 'Effectuer l’action principale de la fonctionnalité.',
						expected:
							'Le rendu visuel et l’état de l’interface reflètent immédiatement la modification.'
					}
				],
				expectedResult: 'La fonctionnalité répond fidèlement sans erreur ni régression.',
				tags: ['nominal', 'p1']
			},
			{
				id: `TC-${code}-02`,
				title: `Cas limite / erreur — ${title}`,
				requirementIds: [reqId],
				type: 'edge',
				priority: 'P1',
				cost: 'free',
				automationStatus: 'manual',
				audience: 'testeur-qa',
				environments: ['web', 'desktop-win', 'desktop-mac', 'desktop-linux'],
				preconditions: ['ImageLab ouvert sur un document vide ou avec un fichier invalide.'],
				steps: [
					{
						step: 1,
						action: 'Déclencher l’action dans un cas limite ou sur une entrée invalide.',
						expected:
							'Un message clair guide l’utilisateur sans figer l’interface ni corrompre le projet.'
					}
				],
				expectedResult: 'Gestion gracieuse des cas limites et erreurs.',
				tags: ['edge', 'p1']
			}
		]
	}
	console.log(JSON.stringify(skeleton, null, '\t'))
	process.exit(0)
}

if (mode === 'page') {
	const [, num, title = 'Nouvelle Grande Page', plane = 'compose'] = args
	if (!num) {
		console.error('Usage: node generate-template.mjs page <num> "<Nom>" <plane>')
		process.exit(1)
	}
	const pNum = pad2(num)
	const slug = title
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '')
	const filename = `${pNum}-${slug}.json`
	const outPath = join(PAGES_DIR, filename)
	if (existsSync(outPath)) {
		console.error(`File already exists: ${outPath}`)
		process.exit(1)
	}
	mkdirSync(PAGES_DIR, { recursive: true })
	const pageDoc = {
		id: `PG-${pNum}`,
		code: slug,
		title,
		plane,
		description: 'Décrire le périmètre fonctionnel complet de cette Grande Page.',
		routes: ['/'],
		entrypoints: ['src/components/studio/StudioRoot.tsx'],
		submodules: [
			{
				id: `SM-${pNum}.01`,
				title: 'Premier sous-module',
				description: 'Décrire le périmètre du sous-module.',
				environments: ['web', 'desktop-win', 'desktop-mac', 'desktop-linux'],
				tools: [
					{
						id: `TL-${pNum}.01.01`,
						title: 'Premier outil',
						kind: 'tool',
						description: 'Décrire cet outil.',
						sourceFiles: ['src/components/studio/StudioRoot.tsx'],
						features: [
							{
								id: `FT-${pNum}.01.01.01`,
								title: 'Première feature',
								summary: 'Décrire le comportement vérifiable.',
								criticality: 'P1',
								environments: ['web', 'desktop-win', 'desktop-mac', 'desktop-linux'],
								personas: ['createur-polyvalent'],
								sourceFiles: ['src/components/studio/StudioRoot.tsx'],
								userNeeds: [
									{
										id: `REQ-${pNum}.01.01.01`,
										asA: 'Créateur ImageLab',
										iWant: 'accomplir cette tâche sans friction',
										soThat: 'produire un résultat fiable',
										businessValue: 'elevee',
										category: 'fonctionnel',
										deliveryStatus: 'livre'
									}
								],
								acceptanceCriteria: [
									{
										id: `AC-${pNum}.01.01.01-01`,
										given: 'un document est ouvert',
										when: "l'action est déclenchée",
										then: 'le résultat conforme est visible'
									}
								],
								tests: [
									{
										id: `TC-${pNum}.01.01.01-01`,
										title: 'Scénario nominal de la feature',
										requirementIds: [`REQ-${pNum}.01.01.01`],
										type: 'nominal',
										priority: 'P1',
										cost: 'free',
										automationStatus: 'manual',
										audience: 'testeur-qa',
										environments: ['web', 'desktop-win', 'desktop-mac', 'desktop-linux'],
										preconditions: ['ImageLab ouvert.'],
										steps: [
											{
												step: 1,
												action: 'Effectuer le geste principal.',
												expected: 'Le résultat attendu apparaît.'
											}
										],
										expectedResult: 'Validation réussie du scénario nominal.',
										tags: ['nominal']
									}
								]
							}
						]
					}
				]
			}
		]
	}
	writeFileSync(outPath, JSON.stringify(pageDoc, null, '\t') + '\n', 'utf8')
	console.log(`✔ Created ${outPath}`)
	process.exit(0)
}

console.log('Usage:')
console.log('  node generate-template.mjs feature <page> <sm> <tl> <ft> "<Titre>"')
console.log('  node generate-template.mjs page <num> "<Nom>" <plane>')
