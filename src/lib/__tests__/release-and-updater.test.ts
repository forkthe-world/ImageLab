import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
	applyVersionBump,
	checkManifestParity,
	computeNextVersion,
	insertChangelogSection,
	isPrereleaseVersion,
	parseSemver,
	readCargoPackageVersion,
	replaceCargoPackageVersion
} from '../../../scripts/release-bump.mjs'
import { checkDesktopUpdate, formatUpdaterError } from '../updater'
import { APP_VERSION, formatVersionDisplay } from '../version'

test('SemVer parser & release bump modes handle stable, alpha/beta/rc and promotion cleanly', () => {
	assert.equal(parseSemver('v0.1.0').raw, '0.1.0')
	assert.equal(parseSemver('0.2.3-alpha.4').preChannel, 'alpha')
	assert.equal(isPrereleaseVersion('0.1.0'), false)
	assert.equal(isPrereleaseVersion('0.1.0-alpha.1'), true)

	assert.equal(computeNextVersion('0.1.0', 'patch'), '0.1.1')
	assert.equal(computeNextVersion('0.1.0', 'minor'), '0.2.0')
	assert.equal(computeNextVersion('0.1.0', 'major'), '1.0.0')
	assert.equal(computeNextVersion('0.1.0', 'alpha'), '0.1.1-alpha.1')
	assert.equal(computeNextVersion('0.1.0-alpha.1', 'alpha'), '0.1.0-alpha.2')
	assert.equal(computeNextVersion('0.1.0-alpha.2', 'beta'), '0.1.0-beta.1')
	assert.equal(computeNextVersion('0.1.0-beta.1', 'rc'), '0.1.0-rc.1')
	assert.equal(computeNextVersion('0.1.0-rc.1', 'patch'), '0.1.0')
	assert.equal(computeNextVersion('0.1.0', 'v0.1.0-alpha.1'), '0.1.0-alpha.1')

	assert.throws(() => parseSemver('not-a-version'))
	assert.throws(() => computeNextVersion('0.1.0', '1.2'))
})

test('Cargo.toml version reader/replacer edits only [package] without touching dependencies', () => {
	const sample = `[package]\nname = "imagelab-desktop"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\nimage = { version = "0.25" }\n`
	assert.equal(readCargoPackageVersion(sample), '0.1.0')
	const updated = replaceCargoPackageVersion(sample, '0.2.0-alpha.1')
	assert.equal(readCargoPackageVersion(updated), '0.2.0-alpha.1')
	assert.ok(updated.includes('image = { version = "0.25" }'))
})

test('applyVersionBump synchronizes all manifests + CHANGELOG and checkManifestParity catches drift', () => {
	const dir = mkdtempSync(join(tmpdir(), 'imagelab-release-test-'))
	try {
		mkdirSync(join(dir, 'src-tauri'), { recursive: true })
		writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'imagelab', version: '0.1.0' }))
		writeFileSync(
			join(dir, 'package-lock.json'),
			JSON.stringify({ name: 'imagelab', version: '0.1.0', packages: { '': { version: '0.1.0' } } })
		)
		writeFileSync(
			join(dir, 'src-tauri', 'tauri.conf.json'),
			JSON.stringify({ productName: 'ImageLab', version: '0.1.0' })
		)
		writeFileSync(
			join(dir, 'src-tauri', 'Cargo.toml'),
			'[package]\nname = "imagelab-desktop"\nversion = "0.1.0"\n'
		)
		writeFileSync(
			join(dir, 'CHANGELOG.md'),
			'# Changelog\n\n## [Unreleased]\n\n## [0.1.0] - 2026-12-31\n'
		)

		assert.equal(checkManifestParity(dir, 'v0.1.0').ok, true)
		assert.equal(checkManifestParity(dir, 'v0.2.0').ok, false)

		// Dry run must leave files untouched
		applyVersionBump(dir, '0.2.0', { dryRun: true })
		assert.equal(checkManifestParity(dir).version, '0.1.0')

		// Real bump synchronizes every manifest and inserts CHANGELOG heading
		applyVersionBump(dir, '0.2.0-alpha.1', { dateIso: '2027-01-05' })
		const check = checkManifestParity(dir, 'v0.2.0-alpha.1')
		assert.equal(check.ok, true)
		assert.equal(check.version, '0.2.0-alpha.1')

		const changelog = readFileSync(join(dir, 'CHANGELOG.md'), 'utf8')
		assert.ok(changelog.includes('## [0.2.0-alpha.1] - 2027-01-05'))

		// Idempotent changelog insertion does not duplicate existing version heading
		const again = insertChangelogSection(changelog, '0.2.0-alpha.1', '2027-01-05', ['dup'])
		assert.equal(again, changelog)

		// Drift in Cargo.toml is detected
		writeFileSync(
			join(dir, 'src-tauri', 'Cargo.toml'),
			'[package]\nname = "imagelab-desktop"\nversion = "0.1.9"\n'
		)
		const drifted = checkManifestParity(dir)
		assert.equal(drifted.ok, false)
		assert.ok(drifted.mismatches.some((m) => m.includes('Cargo.toml')))
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test('Live repository manifests pass strict version parity check', () => {
	const parity = checkManifestParity()
	assert.equal(parity.ok, true, parity.mismatches.join('; '))
	assert.equal(parity.version, APP_VERSION)
})

test('Desktop updater facade safely no-ops outside Tauri and formats version & errors cleanly', async () => {
	const res = await checkDesktopUpdate()
	assert.equal(res.status, 'unsupported')
	assert.equal(res.currentVersion, APP_VERSION)

	assert.equal(formatVersionDisplay('0.1.0'), 'v0.1.0')
	assert.equal(formatVersionDisplay('0.1.0-alpha.1'), 'Alpha 0.1.0-alpha.1')
	assert.equal(formatVersionDisplay('0.2.0-beta.2'), 'Beta 0.2.0-beta.2')
	assert.equal(formatVersionDisplay('1.0.0-rc.1'), 'RC 1.0.0-rc.1')

	assert.ok(formatUpdaterError(new Error('404 Not Found')).includes('manifest'))
	assert.ok(formatUpdaterError(new Error('invalid pubkey signature')).includes('signing key'))
})
