// ImageLab Recette QA — JSON Template Scaffolder
// -----------------------------------------------
// Usage:
//   node scripts/generate-template.mjs page 9 "Nom de la Grande Page" compose
//   node scripts/generate-template.mjs feature 2 1 3 4 "Nom de la Feature"

import { writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DATA_DIR = resolve(__dirname, '..', 'data')

const [, , kind = 'page', ...rest] = process.argv

if (kind === 'page') {
	const num = Number(rest[0] || 9)
	const name = rest[1] || `Nouvelle Grande Page ${num}`
	const workspace = rest[2] || 'compose'
	const slug = name
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/(^-|-$)/g, '')
	const fileName = `${String(num).padStart(2, '0')}-${slug || 'page'}.json`
	const doc = {
		$schema: '../schema/recette.schema.json',
		schemaVersion: '1.0.0',
		page: {
			id: `P${num}`,
			order: num,
			name,
			workspace,
			summary: `Couverture complète des besoins utilisateurs et tests fonctionnels pour ${name}.`,
			subModules: [
				{
					id: `SM-${num}.1`,
					name: 'Sous-module principal',
					description: 'Description précise du sous-module.',
					tools: [
						{
							id: `TL-${num}.1.1`,
							name: 'Outil principal',
							hotkey: '',
							description: 'Rôle de cet outil.',
							features: [
								{
									id: `FT-${num}.1.1.1`,
									name: 'Feature principale',
									summary: 'Comportement attendu et invariant métier.',
									status: 'stable',
									sourceFiles: ['src/components/studio/StudioRoot.tsx'],
									automatedTests: [],
									userNeeds: [
										{
											id: `BES-P${num}-001`,
											persona: 'Créateur',
											story:
												'En tant que créateur, je veux utiliser cette feature afin de produire mon résultat sans friction.',
											businessValue: 'haute',
											acceptanceCriteria: [
												'AC1 : Comportement nominal conforme sans erreur console.',
												'AC2 : Annulation Ctrl+Z et persistance .ilb vérifiées.'
											]
										}
									],
									tests: [
										{
											id: `TC-P${num}-001`,
											title: 'Nominal — Vérification de la feature principale',
											needIds: [`BES-P${num}-001`],
											type: 'nominal',
											priority: 'P1',
											cost: 'free',
											runtime: 'both',
											automation: 'manual',
											preconditions: ['Ouvrir un document actif dans ImageLab.'],
											steps: [
												{
													action: 'Déclencher la feature avec ses valeurs par défaut.',
													expected: 'Le rendu et l’état UI se mettent à jour immédiatement.'
												}
											],
											expectedResult: 'Fonctionnement conforme et réversible par Ctrl+Z.',
											edgeCases: ['Thème Light et Dark', 'Zoom 50 % et 200 %'],
											tags: [workspace]
										}
									]
								}
							]
						}
					]
				}
			]
		}
	}
	const outPath = join(DATA_DIR, fileName)
	writeFileSync(outPath, `${JSON.stringify(doc, null, '\t')}\n`, 'utf8')
	console.log(`Created ${outPath}`)
} else if (kind === 'feature') {
	const [p = '1', sm = '1', tl = '1', ft = '1', name = 'Nouvelle Feature'] = rest
	const snippet = {
		id: `FT-${p}.${sm}.${tl}.${ft}`,
		name,
		summary: 'Description détaillée du comportement attendu.',
		status: 'stable',
		sourceFiles: ['src/components/studio/StudioRoot.tsx'],
		automatedTests: [],
		userNeeds: [
			{
				id: `BES-P${p}-099`,
				persona: 'Créateur',
				story: 'En tant que créateur, je veux … afin de …',
				businessValue: 'haute',
				acceptanceCriteria: ['AC1 : Critère mesurable.']
			}
		],
		tests: [
			{
				id: `TC-P${p}-099`,
				title: `Nominal — ${name}`,
				needIds: [`BES-P${p}-099`],
				type: 'nominal',
				priority: 'P1',
				cost: 'free',
				runtime: 'both',
				automation: 'manual',
				preconditions: ['Document actif ouvert.'],
				steps: [{ action: 'Exécuter le geste utilisateur.', expected: 'Résultat attendu exact.' }],
				expectedResult: 'Critère binaire de validation.',
				edgeCases: [],
				tags: []
			}
		]
	}
	console.log(JSON.stringify(snippet, null, '\t'))
} else {
	console.error('Usage: node generate-template.mjs <page|feature> ...')
	process.exit(1)
}

