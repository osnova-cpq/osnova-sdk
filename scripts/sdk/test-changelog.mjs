#!/usr/bin/env node
// Verifies that every opened package's current version has an entry in CHANGELOG.md.
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { PUBLIC_PACKAGES, REPO_ROOT } from './public-packages.mjs'

const changelogPath = join(REPO_ROOT, 'CHANGELOG.md')
if (!existsSync(changelogPath)) {
  console.error('FAIL: CHANGELOG.md does not exist at repository root')
  process.exit(1)
}

const changelog = readFileSync(changelogPath, 'utf8')
const failures = []

for (const pkg of PUBLIC_PACKAGES) {
  let version
  if (pkg.kind === 'wasm') {
    const cargo = readFileSync(join(REPO_ROOT, pkg.dir, 'Cargo.toml'), 'utf8')
    version = /^version\s*=\s*"([^"]+)"/m.exec(cargo)?.[1]
  } else {
    const pkgJson = JSON.parse(readFileSync(join(REPO_ROOT, pkg.dir, 'package.json'), 'utf8'))
    version = pkgJson.version
  }

  if (!version) {
    failures.push(`${pkg.name}: could not determine current version`)
    continue
  }

  // Expect heading like "## @osnova-cpq/client" followed later by "### 1.0.0" or "## [@osnova-cpq/client@1.0.0]"
  const sectionIdx = changelog.indexOf(`## ${pkg.name}`)
  if (sectionIdx === -1) {
    failures.push(`${pkg.name}: missing "## ${pkg.name}" section in CHANGELOG.md`)
    continue
  }
  const nextSectionIdx = changelog.indexOf('\n## ', sectionIdx + 4)
  const sectionBody = nextSectionIdx === -1 ? changelog.slice(sectionIdx) : changelog.slice(sectionIdx, nextSectionIdx)
  const versionRe = new RegExp(`^###\\s+\\[?${version.replace(/\./g, '\\.')}\\]?\\b`, 'm')
  if (!versionRe.test(sectionBody)) {
    failures.push(`${pkg.name}: missing "### ${version}" entry under "## ${pkg.name}" in CHANGELOG.md`)
  }
}

if (failures.length > 0) {
  console.error('Changelog check FAILED:')
  for (const f of failures) console.error('  -', f)
  process.exit(1)
}

console.log(`PASS: All ${PUBLIC_PACKAGES.length} public packages have current-version entries in CHANGELOG.md.`)
