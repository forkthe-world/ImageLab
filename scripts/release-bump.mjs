// Version Synchronization, SemVer Bump & Changelog Helper
// -------------------------------------------------------
// Description: Keeps package.json, package-lock.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml,
// src-tauri/Cargo.lock, and CHANGELOG.md strictly synchronized. Used both locally (`npm run release`)
// and in CI (`npm run version:check`, Cut Release workflow, and Release Desktop tag validation).

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
export const DEFAULT_ROOT = existsSync(resolve(__dirname, '..', 'package.json'))
	? resolve(__dirname, '..')
	: process.cwd()

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([a-z]+)\.(\d+))?$/

/**
 * Parses a strict SemVer string (`X.Y.Z` or `X.Y.Z-(alpha|beta|rc).N`).
 */
export function parseSemver(raw) {
	const clean = String(raw ?? '')
		.trim()
		.replace(/^v/i, '')
	const m = SEMVER_RE.exec(clean)
	if (!m) {
		throw new Error(
			`Invalid SemVer version "${raw}". Expected X.Y.Z or X.Y.Z-alpha.N / beta.N / rc.N.`
		)
	}
	return {
		major: Number(m[1]),
		minor: Number(m[2]),
		patch: Number(m[3]),
		preChannel: m[4] ?? null,
		preNum: m[5] !== undefined ? Number(m[5]) : null,
		raw: clean
	}
}

export function formatSemver(v) {
	const base = `${v.major}.${v.minor}.${v.patch}`
	return v.preChannel && v.preNum !== null ? `${base}-${v.preChannel}.${v.preNum}` : base
}

export function isPrereleaseVersion(version) {
	return parseSemver(version).preChannel !== null
}

/**
 * Computes the next SemVer version given a bump keyword (`patch`, `minor`, `major`, `alpha`, `beta`, `rc`)
 * or an explicit SemVer string.
 */
export function computeNextVersion(currentRaw, bumpOrExplicit) {
	const cur = parseSemver(currentRaw)
	const mode = String(bumpOrExplicit ?? '').trim()
	if (!mode) {
		throw new Error('Missing bump mode (patch | minor | major | alpha | beta | rc | X.Y.Z).')
	}

	if (mode === 'patch') {
		// Promoting 0.1.0-alpha.2 -> 0.1.0 graduates to stable; otherwise bump patch
		if (cur.preChannel) {
			return formatSemver({ ...cur, preChannel: null, preNum: null })
		}
		return formatSemver({
			major: cur.major,
			minor: cur.minor,
			patch: cur.patch + 1,
			preChannel: null,
			preNum: null
		})
	}
	if (mode === 'minor') {
		return formatSemver({
			major: cur.major,
			minor: cur.minor + 1,
			patch: 0,
			preChannel: null,
			preNum: null
		})
	}
	if (mode === 'major') {
		return formatSemver({
			major: cur.major + 1,
			minor: 0,
			patch: 0,
			preChannel: null,
			preNum: null
		})
	}
	if (mode === 'alpha' || mode === 'beta' || mode === 'rc') {
		if (cur.preChannel === mode && cur.preNum !== null) {
			return formatSemver({ ...cur, preNum: cur.preNum + 1 })
		}
		if (cur.preChannel && cur.preChannel !== mode) {
			// Escalating alpha -> beta -> rc keeps base X.Y.Z
			return formatSemver({ ...cur, preChannel: mode, preNum: 1 })
		}
		// From stable X.Y.Z, start X.Y.Z-alpha.1 if no tag for X.Y.Z yet?
		// Keep explicit and predictable: stable 0.1.0 + alpha -> 0.1.1-alpha.1 unless caller passes explicit 0.1.0-alpha.1.
		return formatSemver({
			major: cur.major,
			minor: cur.minor,
			patch: cur.patch + 1,
			preChannel: mode,
			preNum: 1
		})
	}

	// Explicit version string
	return parseSemver(mode).raw
}

/**
 * Extracts `version = "..."` from the `[package]` section of a Cargo.toml string.
 */
export function readCargoPackageVersion(cargoText) {
	const pkgMatch = /\[package\][\s\S]*?(?=\n\[|$)/.exec(cargoText)
	if (!pkgMatch) throw new Error('Could not find [package] section in Cargo.toml')
	const verMatch = /^\s*version\s*=\s*"([^"]+)"/m.exec(pkgMatch[0])
	if (!verMatch) throw new Error('Could not find version in [package] section of Cargo.toml')
	return verMatch[1]
}

export function replaceCargoPackageVersion(cargoText, nextVersion) {
	const pkgMatch = /\[package\][\s\S]*?(?=\n\[|$)/.exec(cargoText)
	if (!pkgMatch) throw new Error('Could not find [package] section in Cargo.toml')
	const updatedSection = pkgMatch[0].replace(
		/^(\s*version\s*=\s*")([^"]+)(")/m,
		`$1${nextVersion}$3`
	)
	return (
		cargoText.slice(0, pkgMatch.index) +
		updatedSection +
		cargoText.slice(pkgMatch.index + pkgMatch[0].length)
	)
}

/**
 * Reads all canonical version manifests from a repository root and checks strict parity.
 */
export function readManifestVersions(rootDir = DEFAULT_ROOT) {
	const pkgPath = resolve(rootDir, 'package.json')
	const lockPath = resolve(rootDir, 'package-lock.json')
	const tauriPath = resolve(rootDir, 'src-tauri', 'tauri.conf.json')
	const cargoPath = resolve(rootDir, 'src-tauri', 'Cargo.toml')

	const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
	const tauri = JSON.parse(readFileSync(tauriPath, 'utf8'))
	const cargoVersion = readCargoPackageVersion(readFileSync(cargoPath, 'utf8'))

	let lockVersion = null
	let lockRootPkgVersion = null
	if (existsSync(lockPath)) {
		const lock = JSON.parse(readFileSync(lockPath, 'utf8'))
		lockVersion = lock.version ?? null
		lockRootPkgVersion = lock.packages?.['']?.version ?? null
	}

	return {
		packageJson: pkg.version,
		packageLock: lockVersion,
		packageLockRoot: lockRootPkgVersion,
		tauriConf: tauri.version,
		cargoToml: cargoVersion
	}
}

/**
 * @param {string} [rootDir]
 * @param {string | null} [expectTag]
 */
export function checkManifestParity(rootDir = DEFAULT_ROOT, expectTag = null) {
	const versions = readManifestVersions(rootDir)
	const mismatches = []
	const base = parseSemver(versions.packageJson).raw

	if (versions.tauriConf !== base) {
		mismatches.push(`src-tauri/tauri.conf.json (${versions.tauriConf}) !== package.json (${base})`)
	}
	if (versions.cargoToml !== base) {
		mismatches.push(`src-tauri/Cargo.toml (${versions.cargoToml}) !== package.json (${base})`)
	}
	if (versions.packageLock && versions.packageLock !== base) {
		mismatches.push(`package-lock.json (${versions.packageLock}) !== package.json (${base})`)
	}
	if (versions.packageLockRoot && versions.packageLockRoot !== base) {
		mismatches.push(
			`package-lock.json packages[""] (${versions.packageLockRoot}) !== package.json (${base})`
		)
	}
	if (expectTag) {
		const expected = parseSemver(expectTag).raw
		if (expected !== base) {
			mismatches.push(`Git tag (${expectTag}) !== manifests (${base})`)
		}
	}

	return { ok: mismatches.length === 0, version: base, versions, mismatches }
}

function collectRecentCommits(rootDir) {
	try {
		let prevTag = ''
		try {
			prevTag = execFileSync('git', ['describe', '--tags', '--abbrev=0'], {
				cwd: rootDir,
				encoding: 'utf8',
				stdio: ['ignore', 'pipe', 'ignore']
			}).trim()
		} catch {
			prevTag = ''
		}
		const range = prevTag ? `${prevTag}..HEAD` : 'HEAD'
		const raw = execFileSync('git', ['log', range, '--no-merges', '--pretty=format:%s'], {
			cwd: rootDir,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore']
		})
		return raw
			.split(/\r?\n/)
			.map((l) => l.trim())
			.filter((l) => l.length > 0 && !/^chore\(release\):/i.test(l))
			.slice(0, 40)
	} catch {
		return []
	}
}

export function insertChangelogSection(existingText, version, dateIso, commits) {
	const heading = `## [${version}] - ${dateIso}`
	if (existingText.includes(`## [${version}]`)) {
		return existingText
	}
	const bullets =
		commits.length > 0
			? commits.map((c) => `- ${c}`).join('\n')
			: '- Maintenance, craft polish, and stability updates.'
	const section = `${heading}\n\n${bullets}\n`

	const unreleasedMarker = /^## \[Unreleased\][^\n]*\n/m
	const m = unreleasedMarker.exec(existingText)
	if (m) {
		const insertAt = m.index + m[0].length
		const after = existingText.slice(insertAt).replace(/^\n+/, '')
		return `${existingText.slice(0, insertAt)}\n${section}\n${after}`
	}
	return `# Changelog\n\n## [Unreleased]\n\n${section}\n${existingText}`
}

function updateJsonVersionPreserveTabs(filePath, mutator) {
	const obj = JSON.parse(readFileSync(filePath, 'utf8'))
	mutator(obj)
	writeFileSync(filePath, `${JSON.stringify(obj, null, '\t')}\n`, 'utf8')
}

export function applyVersionBump(rootDir, nextVersion, opts = {}) {
	const dryRun = Boolean(opts.dryRun)
	const updateChangelog = opts.changelog !== false
	const dateIso = opts.dateIso ?? new Date().toISOString().slice(0, 10)
	const commits = updateChangelog ? collectRecentCommits(rootDir) : []

	if (dryRun) {
		return { nextVersion, commits, dryRun: true }
	}

	// 1. package.json
	updateJsonVersionPreserveTabs(resolve(rootDir, 'package.json'), (pkg) => {
		pkg.version = nextVersion
	})

	// 2. package-lock.json
	const lockPath = resolve(rootDir, 'package-lock.json')
	if (existsSync(lockPath)) {
		updateJsonVersionPreserveTabs(lockPath, (lock) => {
			lock.version = nextVersion
			if (lock.packages && lock.packages['']) {
				lock.packages[''].version = nextVersion
			}
		})
	}

	// 3. src-tauri/tauri.conf.json
	updateJsonVersionPreserveTabs(resolve(rootDir, 'src-tauri', 'tauri.conf.json'), (conf) => {
		conf.version = nextVersion
	})

	// 4. src-tauri/Cargo.toml
	const cargoPath = resolve(rootDir, 'src-tauri', 'Cargo.toml')
	const nextCargo = replaceCargoPackageVersion(readFileSync(cargoPath, 'utf8'), nextVersion)
	writeFileSync(cargoPath, nextCargo, 'utf8')

	// 5. Refresh Cargo.lock package entry if cargo is available
	try {
		execFileSync(
			'cargo',
			[
				'update',
				'--manifest-path',
				resolve(rootDir, 'src-tauri', 'Cargo.toml'),
				'-p',
				'imagelab-desktop',
				'--offline'
			],
			{ cwd: rootDir, stdio: 'ignore' }
		)
	} catch {
		// Cargo offline lock refresh is best-effort (CI refreshes if Cargo is absent in web-only envs)
	}

	// 6. CHANGELOG.md
	if (updateChangelog) {
		const changelogPath = resolve(rootDir, 'CHANGELOG.md')
		const currentChangelog = existsSync(changelogPath)
			? readFileSync(changelogPath, 'utf8')
			: '# Changelog\n\nAll notable changes to **ImageLab** are documented here.\n\n## [Unreleased]\n'
		const updated = insertChangelogSection(currentChangelog, nextVersion, dateIso, commits)
		writeFileSync(changelogPath, updated, 'utf8')
	}

	return { nextVersion, commits, dryRun: false }
}

function runCli() {
	const args = process.argv.slice(2)
	const flags = new Set(args.filter((a) => a.startsWith('--')))
	const expectTagIdx = args.indexOf('--expect-tag')
	const expectTag = expectTagIdx >= 0 ? args[expectTagIdx + 1] : null
	const positional = args.filter(
		(a, idx) => !a.startsWith('--') && (expectTagIdx < 0 || idx !== expectTagIdx + 1)
	)

	if (flags.has('--check')) {
		const result = checkManifestParity(DEFAULT_ROOT, expectTag)
		if (!result.ok) {
			console.error('✗ Version parity check FAILED:')
			for (const msg of result.mismatches) console.error(`  - ${msg}`)
			process.exit(1)
		}
		console.log(
			`✓ Version parity OK: v${result.version} (package.json, package-lock.json, tauri.conf.json, Cargo.toml)`
		)
		return
	}

	const bumpArg = positional[0]
	if (!bumpArg) {
		console.error(
			'Usage:\n  node scripts/release-bump.mjs --check [--expect-tag vX.Y.Z]\n  node scripts/release-bump.mjs <patch|minor|major|alpha|beta|rc|X.Y.Z> [--dry-run] [--commit-tag] [--push]'
		)
		process.exit(1)
	}

	const parity = checkManifestParity(DEFAULT_ROOT)
	const currentVersion = parity.version
	const nextVersion = computeNextVersion(currentVersion, bumpArg)
	const dryRun = flags.has('--dry-run')
	const commitTag = flags.has('--commit-tag')
	const push = flags.has('--push')
	const prerelease = isPrereleaseVersion(nextVersion)

	const out = applyVersionBump(DEFAULT_ROOT, nextVersion, { dryRun })
	const summary = {
		previousVersion: currentVersion,
		nextVersion,
		tag: `v${nextVersion}`,
		prerelease,
		dryRun,
		commitsIncluded: out.commits.length
	}
	console.log(JSON.stringify(summary, null, 2))

	if (dryRun) {
		if (out.commits.length > 0) {
			console.log('\nChangelog entries preview:')
			for (const c of out.commits.slice(0, 15)) console.log(`  - ${c}`)
		}
		return
	}

	if (commitTag) {
		execFileSync(
			'git',
			[
				'add',
				'package.json',
				'package-lock.json',
				'src-tauri/tauri.conf.json',
				'src-tauri/Cargo.toml',
				'src-tauri/Cargo.lock',
				'CHANGELOG.md'
			],
			{ cwd: DEFAULT_ROOT, stdio: 'inherit' }
		)
		execFileSync('git', ['commit', '-m', `chore(release): v${nextVersion}`], {
			cwd: DEFAULT_ROOT,
			stdio: 'inherit'
		})
		execFileSync('git', ['tag', '-a', `v${nextVersion}`, '-m', `ImageLab v${nextVersion}`], {
			cwd: DEFAULT_ROOT,
			stdio: 'inherit'
		})
		if (push) {
			execFileSync('git', ['push', 'origin', 'HEAD', '--follow-tags'], {
				cwd: DEFAULT_ROOT,
				stdio: 'inherit'
			})
		} else {
			console.log(
				`\nCreated commit and tag v${nextVersion}. Push when ready:\n  git push origin HEAD --follow-tags`
			)
		}
	}
}

const currentFile = fileURLToPath(import.meta.url)
const invokedDirectly =
	Boolean(process.argv[1]) &&
	basename(currentFile) === 'release-bump.mjs' &&
	resolve(process.argv[1]) === currentFile
if (invokedDirectly) {
	runCli()
}
