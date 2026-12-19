#!/usr/bin/env node
// The `exports` contract of the six public packages (SDK-PACK): every entry names `types` first and `default` (never `import`, which
// Node's require(esm), from 22.12.0, does not follow), the client's staged subpaths are the ones its own package.json declares, and
// the Node floor is the first version with require(esm) unflagged. Reads config.mjs and, when built, the resolver's package.json.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PUBLIC_PACKAGES, REPO_ROOT, SDK_NODE_ENGINE } from './public-packages.mjs'

assert.equal(SDK_NODE_ENGINE, '>=22.12.0', 'the Node floor is the first release where require(esm) works without a flag')

function checkEntry(owner, subpath, entry) {
  if (typeof entry === 'string') return
  const keys = Object.keys(entry)
  assert.ok(!keys.includes('import'), `${owner} "${subpath}": a bare "import" condition breaks require(esm); use "default"`)
  if (keys.includes('types')) assert.equal(keys[0], 'types', `${owner} "${subpath}": "types" must come first`)
  assert.ok(keys.includes('default'), `${owner} "${subpath}": no "default" condition`)
}

for (const pkg of PUBLIC_PACKAGES.filter((p) => p.exports)) {
  for (const [subpath, entry] of Object.entries(pkg.exports)) checkEntry(pkg.name, subpath, entry)
}

// the staged client carries every subpath of its workspace package.json
const client = PUBLIC_PACKAGES.find((p) => p.key === 'client')
const repoClient = JSON.parse(readFileSync(join(REPO_ROOT, 'packages', 'client', 'package.json'), 'utf8'))
assert.deepEqual(Object.keys(client.exports).sort(), Object.keys(repoClient.exports).sort(), 'staged client subpaths differ from packages/client/package.json')

const resolverManifest = join(REPO_ROOT, 'packages', 'visual-manifest', 'npm', 'pkg', 'package.json')
if (existsSync(resolverManifest)) {
  const manifest = JSON.parse(readFileSync(resolverManifest, 'utf8'))
  for (const [subpath, entry] of Object.entries(manifest.exports)) checkEntry('@osnova-cpq/visual-resolver', subpath, entry)
  assert.equal(manifest.engines.node, SDK_NODE_ENGINE)
}
console.log('PASS: the exports of the public packages use types first and "default"; the client subpaths match; the Node floor is', SDK_NODE_ENGINE)

// Internal ranges of the staged manifests (SDK-PACK #3): never `*`, and each caret floor is satisfied by the sibling's staged version.
const gte = (a, b) => a.split('.').map(Number).reduce((r, n, i) => r ?? (n === Number(b.split('.')[i]) ? undefined : n > Number(b.split('.')[i])), undefined) ?? true
const staged = PUBLIC_PACKAGES.filter((p) => existsSync(join(p.stageDir, 'package.json'))).map((p) => JSON.parse(readFileSync(join(p.stageDir, 'package.json'), 'utf8')))
const versions = new Map(staged.map((m) => [m.name, m.version]))
for (const m of staged) {
  for (const field of ['dependencies', 'peerDependencies']) {
    for (const [dep, range] of Object.entries(m[field] ?? {})) {
      if (!versions.has(dep)) continue
      assert.match(range, /^\^\d+\.\d+\.\d+$/, `${m.name} ${field} ${dep}: "${range}" is not a caret range`)
      const floor = range.slice(1)
      assert.equal(floor.split('.')[0], versions.get(dep).split('.')[0], `${m.name} ${field} ${dep}: ${range} is another major than the staged ${versions.get(dep)}`)
      assert.ok(gte(versions.get(dep), floor), `${m.name} ${field} ${dep}: ${range} is above the staged ${versions.get(dep)}`)
    }
  }
}
const react = staged.find((m) => m.name.endsWith('/client-react'))
if (react) {
  assert.ok(react.peerDependencies['@osnova-cpq/client'] && !react.dependencies['@osnova-cpq/client'], 'client-react takes @osnova-cpq/client as a peer, so an app holds one copy')
  assert.equal(react.peerDependencies.react, '^18.0.0 || ^19.0.0')
}
