#!/usr/bin/env node
// @osnova-cpq/visual-resolver in a clean Node project (SDK-PACK #2): `await init()` loads the Wasm without fetch(file://), twice and
// concurrently is one load, the Wasm file resolves as a package subpath, and the browser/Worker (default) entry is a different file
// that still exports the same API.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PUBLIC_PACKAGES, REPO_ROOT } from './public-packages.mjs'

const pkg = PUBLIC_PACKAGES.find((p) => p.key === 'visual-resolver')
const work = mkdtempSync(join(tmpdir(), 'osnova-resolver-entry-'))
try {
  const tgz = join(work, execFileSync('npm', ['pack', '--silent', '--pack-destination', work], { cwd: pkg.stageDir, encoding: 'utf8' }).trim().split('\n').pop())
  const app = join(work, 'app')
  mkdirSync(app)
  writeFileSync(join(app, 'package.json'), '{"name":"resolver-entry-app","private":true,"type":"module"}\n')
  execFileSync('npm', ['install', '--offline', '--no-audit', '--no-fund', tgz], { cwd: app, stdio: 'inherit' })
  const doc = readFileSync(join(REPO_ROOT, 'packages', 'api-types', 'examples', 'catalog-document-visuals.json'), 'utf8')
  writeFileSync(join(app, 'smoke.mjs'), `
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import init, { resolve, version } from '@osnova-cpq/visual-resolver'
const calls = [init(), init()]
assert.equal(calls[0], calls[1], 'concurrent init calls share one load')
await Promise.all(calls)
assert.equal(await init(), await init(), 'init is idempotent')
assert.ok(version().length > 0)
const visuals = JSON.parse(readFileSync('./catalog-document-visuals.json', 'utf8')).visuals
assert.ok(Array.isArray(JSON.parse(resolve(JSON.stringify(visuals), new Uint32Array([]))).combination_views))
// the Wasm is a package subpath, and the default (browser, Worker) entry is its own file with the same API
const wasm = import.meta.resolve('@osnova-cpq/visual-resolver/visual_resolver_bg.wasm')
assert.ok(wasm.endsWith('/visual_resolver_bg.wasm'))
assert.ok(readFileSync(new URL(wasm)).length > 0)
const nodeEntry = import.meta.resolve('@osnova-cpq/visual-resolver')
assert.ok(nodeEntry.endsWith('/visual_resolver_node.js'), nodeEntry)
const web = await import(new URL('./visual_resolver_web.js', nodeEntry).href)
assert.deepEqual(Object.keys(web).sort(), Object.keys(await import('@osnova-cpq/visual-resolver')).sort())
console.log('ok')
`)
  writeFileSync(join(app, 'catalog-document-visuals.json'), doc)
  const out = execFileSync('node', ['--no-warnings', 'smoke.mjs'], { cwd: app, encoding: 'utf8' })
  assert.equal(out.trim(), 'ok')
  console.log('PASS: @osnova-cpq/visual-resolver initialises in Node without fetch(file://), idempotently, and exports the Wasm subpath')
} finally {
  rmSync(work, { recursive: true, force: true })
}
