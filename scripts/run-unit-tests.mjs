// Multi-file Unit Test Runner
// ---------------------------
// Description: Discovers all src/lib/__tests__/*.test.ts files, bundles each via esbuild JS API
// for Node ESM, runs them with node --test, and cleans up .test-dist/.

import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'

const rootDir = resolve(import.meta.dirname, '..')
const testsDir = join(rootDir, 'src', 'lib', '__tests__')
const outDir = join(rootDir, '.test-dist')

const testFiles = readdirSync(testsDir)
	.filter((f) => f.endsWith('.test.ts'))
	.sort()

if (testFiles.length === 0) {
	console.error('No *.test.ts files found in src/lib/__tests__')
	process.exit(1)
}

rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

try {
	const builtFiles = await Promise.all(
		testFiles.map(async (file) => {
			const entry = join(testsDir, file)
			const outFile = join(outDir, file.replace(/\.ts$/, '.mjs'))
			await build({
				entryPoints: [entry],
				bundle: true,
				platform: 'node',
				format: 'esm',
				outfile: outFile
			})
			return outFile
		})
	)

	const run = spawnSync(process.execPath, ['--test', ...builtFiles], {
		cwd: rootDir,
		stdio: 'inherit'
	})
	process.exitCode = run.status ?? 1
} finally {
	rmSync(outDir, { recursive: true, force: true })
}
