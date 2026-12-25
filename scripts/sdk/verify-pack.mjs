#!/usr/bin/env node
// Runs `npm pack --dry-run --json` in each package's staging directory and asserts
// that only allowed files (dist/, bin/, schemas/, openapi/, README, LICENSE, NOTICE, CHANGELOG, SECURITY, package.json, or visual_resolver*) are included.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { PUBLIC_PACKAGES } from './public-packages.mjs'

const ALLOWED_BY_KEY = {
  'api-types': /^(package\.json|README\.md|LICENSE|NOTICE|CHANGELOG\.md|SECURITY\.md|dist\/.+\.(js|d\.ts|cjs|d\.cts)|schemas\/.+\.json|openapi\/.+\.yaml)$/,
  client: /^(package\.json|README\.md|LICENSE|NOTICE|CHANGELOG\.md|SECURITY\.md|dist\/.+\.(js|d\.ts))$/,
  'client-react': /^(package\.json|README\.md|LICENSE|NOTICE|CHANGELOG\.md|SECURITY\.md|dist\/.+\.(js|d\.ts))$/,
  configurator: /^(package\.json|README\.md|LICENSE|NOTICE|CHANGELOG\.md|SECURITY\.md|dist\/.+\.(js|d\.ts|wasm))$/,
  cli: /^(package\.json|README\.md|LICENSE|NOTICE|CHANGELOG\.md|SECURITY\.md|bin\/osnova\.js|dist\/.+\.(js|d\.ts))$/,
  'visual-resolver': /^(package\.json|README\.md|LICENSE|NOTICE|CHANGELOG\.md|SECURITY\.md|visual_resolver_bg\.wasm|visual_resolver(_web|_node)?\.js|visual_resolver(_entry)?\.d\.ts|visual_resolver_bg\.wasm\.d\.ts)$/,
}

const failures = []
const packedSummary = {}

for (const pkg of PUBLIC_PACKAGES) {
  if (!existsSync(pkg.stageDir)) {
    failures.push(`${pkg.name}: staging directory missing at ${pkg.stageDir}`)
    continue
  }

  const out = execFileSync('npm', ['pack', '--dry-run', '--json'], {
    cwd: pkg.stageDir,
    encoding: 'utf8',
  })
  const parsed = JSON.parse(out)
  const files = parsed[0]?.files?.map((f) => f.path) ?? []
  packedSummary[pkg.name] = files

  const allowRe = ALLOWED_BY_KEY[pkg.key]
  for (const file of files) {
    if (!allowRe.test(file)) {
      failures.push(`${pkg.name}: unexpected packed file "${file}"`)
    }
  }
  for (const reqFile of ['package.json', 'README.md', 'LICENSE', 'NOTICE', 'CHANGELOG.md', 'SECURITY.md']) {
    if (!files.includes(reqFile)) {
      failures.push(`${pkg.name}: missing required file "${reqFile}"`)
    }
  }
}

if (failures.length > 0) {
  console.error('npm pack --dry-run verification FAILED:')
  for (const f of failures) console.error('  -', f)
  process.exit(1)
}

console.log('PASS: npm pack --dry-run verified for all staged packages:')
for (const [name, files] of Object.entries(packedSummary)) {
  console.log(`  ${name} (${files.length} files): ${files.join(', ')}`)
}
