#!/usr/bin/env node
// Packs all opened packages into tarballs, installs them into an empty temporary project
// with zero workspace links, compiles consumer.ts under `tsc --strict`, and executes
// one call per package against fixtures. Before that, the client is installed alone, as the
// quickstart installs it: what only shows up without its siblings beside it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PUBLIC_PACKAGES, REPO_ROOT, SDK_SCOPE } from './public-packages.mjs'

// Pinned gate tools, fetched with npx (CI has the network; a local run needs it once, then npx's cache serves them)
const PUBLINT = 'publint@0.3.25'
const ATTW = '@arethetypeswrong/cli@0.18.6'
// The Node floor of the packages (SDK_NODE_ENGINE): the smoke tests run on exactly 22.12.0, the first release that loads ES modules from require()
const NODE_FLOOR = '22.12.0'
const npx = (args, opts = {}) => execFileSync('npx', ['--yes', ...args], { stdio: 'inherit', ...opts })
function runOnNodeFloor(file, cwd) {
  if (process.versions.node === NODE_FLOOR) return execFileSync(process.execPath, [file], { cwd, stdio: 'inherit' })
  npx([`node@${NODE_FLOOR}`, file], { cwd })
}

/** Copies development tools from this repository into a consumer's node_modules, so they need no network. */
function borrow(dir, deps) {
  for (const dep of deps) {
    const dest = join(dir, 'node_modules', dep)
    if (existsSync(dest)) continue
    const found = [REPO_ROOT, join(REPO_ROOT, 'packages', 'client-react'), join(REPO_ROOT, 'packages', 'client')]
      .map((root) => join(root, 'node_modules', dep))
      .find((c) => existsSync(c))
    if (found) {
      mkdirSync(join(dest, '..'), { recursive: true })
      cpSync(found, dest, { recursive: true })
    }
  }
}

const json = (value) => JSON.stringify(value, null, 2) + '\n'
const fixture = (name) => join(REPO_ROOT, 'packages', 'api-types', 'examples', name)

/** Compiles `file` as NodeNext and as a bundler resolves it, each with skipLibCheck off and on, then runs it in Node. */
function compileAndRun(dir, file) {
  writeFileSync(
    join(dir, 'tsconfig.json'),
    json({
      compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', strict: true, types: ['node'], outDir: './out' },
      files: [file],
    })
  )
  const tsc = (...args) => execFileSync('node', [join(dir, 'node_modules', 'typescript', 'bin', 'tsc'), ...args], { cwd: dir, stdio: 'inherit' })
  // off: a type that cannot be resolved is an error. On, as most apps have it: it is silently `any`, so only the probes catch it
  for (const skipLibCheck of ['false', 'true']) {
    tsc('--noEmit', '--skipLibCheck', skipLibCheck)
    tsc('--noEmit', '--skipLibCheck', skipLibCheck, '--module', 'ESNext', '--moduleResolution', 'bundler')
  }
  tsc()
  execFileSync('node', [join(dir, 'out', file.replace(/\.ts$/, '.js'))], { cwd: dir, stdio: 'inherit' })
}

/**
 * The client installed alone (SDK-TYPES): every entry but ./validate has real types and loads with no other package, and
 * ./validate works once @osnova-cpq/api-types is installed beside it.
 */
function testClientAlone(dir, clientTgz, apiTypesTgz) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), json({ name: 'osnova-client-alone', version: '1.0.0', private: true, type: 'module' }))
  const install = (tgz) => {
    execFileSync('npm', ['install', '--no-audit', '--no-fund', tgz], { cwd: dir, stdio: 'inherit' })
  }
  const installed = () => readdirSync(join(dir, 'node_modules')).filter((n) => !n.startsWith('.'))

  install(clientTgz)
  assert.deepEqual(installed(), [SDK_SCOPE], 'the client installs nothing else (no runtime dependency)')
  assert.deepEqual(readdirSync(join(dir, 'node_modules', SDK_SCOPE)), ['client'], 'the client is alone')
  borrow(dir, ['typescript', '@types/node', 'undici-types'])

  // Each @ts-expect-error is an error only while the type is known: an `any` accepts the number and the unused directive fails
  writeFileSync(
    join(dir, 'alone.ts'),
    `import assert from 'node:assert/strict'
import { Money, type Catalog, type CatalogDocument, type Configuration, type EvaluateResponse, type RulesetVersion, type Session } from '${SDK_SCOPE}/client'
import { daysFromIso, isoFromDays } from '${SDK_SCOPE}/client/dates'
import { formatMoney } from '${SDK_SCOPE}/client/format'
import { parseLink, toLink } from '${SDK_SCOPE}/client/link'
import { messageForUk } from '${SDK_SCOPE}/client/locales/uk'
import { requestQuote, type QuoteRequestCreateReply } from '${SDK_SCOPE}/client/quote-request'
import { createQuotesClient, QuoteError, type Quote, type QuoteIssueRequest, type QuotesClient } from '${SDK_SCOPE}/client/quotes'
import { resolveOption, type ResolveOptionParams } from '${SDK_SCOPE}/client/resolve'

// @ts-expect-error
export const response: EvaluateResponse = 1
// @ts-expect-error
export const version: RulesetVersion = 1
// @ts-expect-error
export const document: CatalogDocument = 1
// @ts-expect-error
export const documentOfCatalog: Catalog['document'] = 1
// @ts-expect-error
export const raw: Configuration['raw'] = 1
// @ts-expect-error
export const request: ReturnType<Session['toRequest']> = 1
// @ts-expect-error
export const reply: QuoteRequestCreateReply = 1
// @ts-expect-error
export const replyOfCall: Awaited<ReturnType<typeof requestQuote>> = 1
// @ts-expect-error
export const issueBody: QuoteIssueRequest = 1
// @ts-expect-error
export const stored: Quote = 1
// @ts-expect-error
export const issued: Awaited<ReturnType<QuotesClient['issue']>>['quote'] = 1
// @ts-expect-error
export const evaluated: Awaited<ReturnType<ResolveOptionParams['evaluate']>> = 1

assert.equal(new Money(1999n, 'EUR').toString(), '19.99')
assert.equal(isoFromDays(daysFromIso('2026-11-10')!), '2026-11-10')
assert.ok(formatMoney(1999n, 'EUR', 'en').includes('19.99'))
assert.equal(toLink(parseLink('s=0.1').state), 's=0.1')
assert.ok(messageForUk('NETWORK').sentence.length > 0)
assert.equal(typeof requestQuote, 'function')
assert.equal(typeof resolveOption, 'function')
assert.throws(() => createQuotesClient({ quoteApiUrl: 'https://quotes.example', secretKey: 'osn_pk_live_x' }), /publishable/)
const refused = new QuoteError(422, 'CONFIGURATION_NOT_QUOTABLE', 'No.', 'positions', { position: 1 })
assert.deepEqual([refused.status, refused.position, refused.retryable], [422, 1, false])
console.log('PASS: @osnova-cpq/client alone: real types, and every entry but ./validate loads')
`
  )
  compileAndRun(dir, 'alone.ts')

  install(apiTypesTgz)
  borrow(dir, ['typescript', '@types/node', 'undici-types']) // npm install prunes what it did not install
  cpSync(fixture('evaluate-invalid.json'), join(dir, 'evaluate-response.json'))
  cpSync(fixture('catalog-document.json'), join(dir, 'catalog-document.json'))
  // the client carries its own copy of api-types' types: values of one must pass as the other, both ways
  writeFileSync(
    join(dir, 'validate.ts'),
    `import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { CatalogDocument as ApiDocument, EvaluateRequest as ApiRequest, EvaluateResponse as ApiResponse, RulesetVersion as ApiVersion } from '${SDK_SCOPE}/api-types'
import { Catalog, createOsnova, hydrateConfiguration, type EvaluateRequest, type EvaluateResponse, type RulesetVersion } from '${SDK_SCOPE}/client'
import { parseCatalogDocument, parseEvaluateRequest, parseEvaluateResponse, type Parsed } from '${SDK_SCOPE}/client/validate'

// @ts-expect-error
export const parsedRequest: Parsed<EvaluateRequest> = 1
// @ts-expect-error
export const validated: ReturnType<typeof parseEvaluateResponse> = 1

const read = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'))
assert.equal(parseEvaluateRequest({}).ok, false)
const document = parseCatalogDocument(read('./catalog-document.json'))
const response = parseEvaluateResponse(read('./evaluate-response.json'))
assert.ok(document.ok && response.ok)

// api-types -> client
const catalog = new Catalog(document.value, response.value.ruleset_version, 'https://assets.example')
const fromApi: EvaluateResponse = response.value
const version: RulesetVersion = response.value.ruleset_version
assert.equal(hydrateConfiguration(catalog, response.value).status, response.value.status)

// client -> api-types, with a request the client builds itself
const osnova = createOsnova({ baseUrl: 'https://edge.example' })
const built = new Catalog(document.value, response.value.ruleset_version, 'https://assets.example', undefined, osnova.transport)
  .session({ region: 'EU', currency: 'EUR' })
  .toRequest()
const toApiRequest: ApiRequest = built
const toApiReply: ApiResponse = fromApi
const toApiVersion: ApiVersion = version
const toApiDocument: ApiDocument = catalog.document
assert.equal(parseEvaluateRequest(toApiRequest).ok, true)
assert.ok(toApiReply && toApiVersion && toApiDocument)
console.log('PASS: @osnova-cpq/client/validate beside @osnova-cpq/api-types')
`
  )
  compileAndRun(dir, 'validate.ts')
}

const work = mkdtempSync(join(tmpdir(), 'osnova-tarball-install-'))
const tarDir = join(work, 'tarballs')
const consumerDir = join(work, 'consumer')
mkdirSync(tarDir, { recursive: true })
mkdirSync(consumerDir, { recursive: true })

try {
  // 1. Pack all staged packages
  const tgzPaths = []
  for (const pkg of PUBLIC_PACKAGES) {
    assert.ok(existsSync(pkg.stageDir), `Staging dir missing: ${pkg.stageDir}`)
    const out = execFileSync('npm', ['pack', '--pack-destination', tarDir], {
      cwd: pkg.stageDir,
      encoding: 'utf8',
    })
    const tgzName = out.trim().split('\n').pop().trim()
    tgzPaths.push(resolve(tarDir, tgzName))
  }

  // 1b. Lint every tarball as a consumer's tools see it: publint (exports, files, types), and are-the-types-wrong for ESM-only packages
  for (const tgz of tgzPaths) {
    npx([PUBLINT, 'run', '--strict', tgz])
    npx([ATTW, tgz, '--profile', 'esm-only', '--no-emoji'])
  }

  // 1c. The client alone
  const tarball = (key) => tgzPaths[PUBLIC_PACKAGES.findIndex((p) => p.key === key)]
  testClientAlone(join(work, 'client-alone'), tarball('client'), tarball('api-types'))

  // 2. Initialize empty consumer project (no workspace links)
  writeFileSync(
    join(consumerDir, 'package.json'),
    JSON.stringify(
      {
        name: 'osnova-tarball-consumer-test',
        version: '1.0.0',
        private: true,
        type: 'module',
      },
      null,
      2
    ) + '\n'
  )

  // Install the tarballs as an app would, peer dependencies included (react and the one @osnova-cpq/client of client-react): this
  // needs the registry for third-party packages (ajv, react), as the gate tools above do; the @osnova-cpq packages come from the tarballs
  execFileSync('npm', ['install', '--no-audit', '--no-fund', ...tgzPaths], {
    cwd: consumerDir,
    stdio: 'inherit',
  })

  // One copy of each package in the tree: a React app must not hold two @osnova-cpq/client (two Money classes, two caches)
  for (const pkg of PUBLIC_PACKAGES) {
    const copies = execFileSync('find', ['node_modules', '-type', 'd', '-path', `*/${pkg.name}`, '-not', '-path', '*/node_modules/*/node_modules/*/node_modules/*'], { cwd: consumerDir, encoding: 'utf8' }).trim().split('\n').filter(Boolean)
    assert.deepEqual(copies, [`node_modules/${pkg.name}`], `${pkg.name} is installed once`)
  }
  const dupes = JSON.parse(execFileSync('npm', ['find-dupes', '--json', '--no-audit', '--no-fund'], { cwd: consumerDir, encoding: 'utf8' }))
  assert.deepEqual([dupes.add, dupes.remove, dupes.change].flat(), [], 'npm find-dupes finds nothing to deduplicate')

  // Ensure react/typescript/@types are available in consumer node_modules without hitting network
  borrow(consumerDir, ['typescript', 'react', '@types/node', 'undici-types', '@types/react', 'csstype'])

  // Copy fixtures
  const evalRespFixture = join(REPO_ROOT, 'packages', 'api-types', 'examples', 'evaluate-invalid.json')
  const catalogFixture = join(REPO_ROOT, 'packages', 'api-types', 'examples', 'catalog-document.json')
  const visualsFixture = join(REPO_ROOT, 'packages', 'api-types', 'examples', 'catalog-document-visuals.json')
  cpSync(evalRespFixture, join(consumerDir, 'evaluate-response.json'))
  cpSync(catalogFixture, join(consumerDir, 'catalog-document.json'))
  cpSync(visualsFixture, join(consumerDir, 'catalog-document-visuals.json'))

  // 3. Write strict TypeScript consumer
  writeFileSync(
    join(consumerDir, 'tsconfig.json'),
    JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2022',
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          strict: true,
          skipLibCheck: false,
          types: ['node'],
          outDir: './out',
        },
        include: ['consumer.ts'],
      },
      null,
      2
    ) + '\n'
  )
  // the same consumer as a bundler resolves it (Vite, esbuild, webpack): conditions and subpaths without file extensions
  writeFileSync(
    join(consumerDir, 'tsconfig.bundler.json'),
    JSON.stringify(
      { extends: './tsconfig.json', compilerOptions: { module: 'ESNext', moduleResolution: 'bundler', noEmit: true } },
      null,
      2
    ) + '\n'
  )

  const consumerTs = `import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { parseEvaluateResponse, type EvaluateResponse } from '${SDK_SCOPE}/api-types'
import { Money } from '${SDK_SCOPE}/client'
import { parseEvaluateRequest } from '${SDK_SCOPE}/client/validate'
import { messageForUk, SUPPORTED_LANGUAGES } from '${SDK_SCOPE}/client/locales/uk'
import { daysFromIso, isoFromDays } from '${SDK_SCOPE}/client/dates'
import { parseLink, toLink } from '${SDK_SCOPE}/client/link'
import { requestQuote } from '${SDK_SCOPE}/client/quote-request'
import type { OsnovaChangeDetail, OsnovaQuoteRequestedDetail } from '${SDK_SCOPE}/configurator'
import { useConfigurator } from '${SDK_SCOPE}/client-react'
import { runCli } from '${SDK_SCOPE}/cli'
import { initSync, resolve as resolveVisual, version as resolverVersion } from '${SDK_SCOPE}/visual-resolver'

// 1. @osnova-cpq/api-types
const rawEval: unknown = JSON.parse(readFileSync('./evaluate-response.json', 'utf8'))
const parsed = parseEvaluateResponse(rawEval)
assert.equal(parsed.ok, true, 'parseEvaluateResponse failed on fixture')
const reply: EvaluateResponse = parsed.value
assert.ok(reply.status === 'valid' || reply.status === 'invalid')

// 2. @osnova-cpq/client, @osnova-cpq/client/validate & @osnova-cpq/client/locales/uk
const money = new Money(1999n, 'EUR')
assert.equal(money.toString(), '19.99')
const badReq = parseEvaluateRequest({})
assert.equal(badReq.ok, false)
assert.deepEqual([...SUPPORTED_LANGUAGES], ['en', 'uk'])
assert.ok(messageForUk('NETWORK').sentence.length > 0)
assert.equal(toLink(parseLink('s=0.1').state), 's=0.1')
assert.equal(isoFromDays(daysFromIso('2026-11-10')!), '2026-11-10')

// 3. @osnova-cpq/client-react
assert.equal(typeof useConfigurator, 'function')

// 4. @osnova-cpq/cli
assert.equal(typeof runCli, 'function')
const cliCode = await runCli(['typegen', '--catalog', './catalog-document.json', '--out', './generated-catalog.d.ts'])
assert.equal(cliCode, 0)

// 5. @osnova-cpq/visual-resolver
const wasmBytes = readFileSync('./node_modules/${SDK_SCOPE}/visual-resolver/visual_resolver_bg.wasm')
initSync({ module: wasmBytes })
assert.ok(resolverVersion().length > 0)
const visualsDoc = JSON.parse(readFileSync('./catalog-document-visuals.json', 'utf8')) as { visuals: unknown }
const res = JSON.parse(resolveVisual(JSON.stringify(visualsDoc.visuals), new Uint32Array([]))) as { combination_views: unknown[] }
assert.ok(Array.isArray(res.combination_views))

// 6. @osnova-cpq/configurator: the files a page loads, side by side, self-contained; and the client subpath it depends on
assert.equal(typeof requestQuote, 'function')
const typed: { change?: OsnovaChangeDetail; requested?: OsnovaQuoteRequestedDetail } = {}
assert.deepEqual(Object.keys(typed), [])
const pkgDir = './node_modules/${SDK_SCOPE}/configurator'
const manifest = JSON.parse(readFileSync(pkgDir + '/package.json', 'utf8')) as { exports: Record<string, unknown>; license: string; private: boolean }
assert.equal(manifest.license, 'Apache-2.0')
assert.ok(manifest.exports['.'] && manifest.exports['./classic'])
for (const f of ['index.js', 'osnova-configurator.classic.js', 'media.js', 'visuals.js', 'visual_resolver_bg.wasm', 'drawing.js', 'drawing_bg.wasm', 'basket.js', 'unblock.js', 'price-details.js', 'quote.js', 'index.d.ts']) {
  assert.ok(existsSync(pkgDir + '/dist/' + f), 'configurator dist/' + f + ' is in the tarball')
}
const esm = readFileSync(pkgDir + '/dist/index.js', 'utf8')
assert.ok(!esm.includes('from "${SDK_SCOPE}/') && !esm.includes("from '${SDK_SCOPE}/"), 'the element file imports no workspace package: it is one self-contained file')
const classic = readFileSync(pkgDir + '/dist/osnova-configurator.classic.js', 'utf8')
assert.ok(!classic.slice(0, 200).includes('import.meta') && classic.includes('osnova-configurator'), 'the classic file is a plain script defining the element')
assert.ok(!(esm + classic).includes('eval(') && !(esm + classic).includes('new Function('), 'no eval or new Function in the files')

console.log('PASS: All 6 installed tarball packages compiled under tsc --strict and executed against fixtures!')
`
  writeFileSync(join(consumerDir, 'consumer.ts'), consumerTs)

  // 4. Compile under tsc --strict and execute
  const tscJs = join(consumerDir, 'node_modules', 'typescript', 'bin', 'tsc')
  execFileSync('node', [tscJs, '--noEmit', '--skipLibCheck', 'false'], { cwd: consumerDir, stdio: 'inherit' })
  execFileSync('node', [tscJs, '--noEmit', '--skipLibCheck', 'false', '-p', 'tsconfig.bundler.json'], { cwd: consumerDir, stdio: 'inherit' })
  execFileSync('node', [tscJs], { cwd: consumerDir, stdio: 'inherit' })
  execFileSync('node', [join(consumerDir, 'out', 'consumer.js')], { cwd: consumerDir, stdio: 'inherit' })

  // Node 22.12.0 (the floor): require() of the ES modules, and the resolver's Wasm without fetch(file://)
  writeFileSync(join(consumerDir, 'smoke-require.cjs'), `const assert = require('node:assert/strict')
const { createRequire } = require('node:module')
const req = createRequire(__filename)
const client = req('${SDK_SCOPE}/client')
assert.equal(new client.Money(1999n, 'EUR').toString(), '19.99')
const link = req('${SDK_SCOPE}/client/link')
assert.equal(typeof link.parseLink, 'function')
assert.equal(typeof req('${SDK_SCOPE}/client/resolve').resolveOption, 'function')
assert.equal(typeof req('${SDK_SCOPE}/api-types').parseEvaluateResponse, 'function')
console.log('PASS: require() of @osnova-cpq/client on Node ' + process.versions.node)
`)
  writeFileSync(join(consumerDir, 'smoke-resolver.mjs'), `import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import init, { resolve, version } from '${SDK_SCOPE}/visual-resolver'
await init()
await init()
assert.ok(version().length > 0)
const visuals = JSON.parse(readFileSync('./catalog-document-visuals.json', 'utf8')).visuals
assert.ok(Array.isArray(JSON.parse(resolve(JSON.stringify(visuals), new Uint32Array([]))).combination_views))
console.log('PASS: init() of @osnova-cpq/visual-resolver without fetch(file://) on Node ' + process.versions.node)
`)
  runOnNodeFloor('smoke-require.cjs', consumerDir)
  runOnNodeFloor('smoke-resolver.mjs', consumerDir)

  // Also test the CLI binary directly via ./node_modules/.bin/osnova
  const osnovaBin = join(consumerDir, 'node_modules', '.bin', 'osnova')
  execFileSync(osnovaBin, ['check', '--catalog', './catalog-document.json', '--file', './generated-catalog.d.ts'], {
    cwd: consumerDir,
    stdio: 'inherit',
  })
  console.log('PASS: osnova CLI binary check passed in isolated consumer project!')
} finally {
  rmSync(work, { recursive: true, force: true })
}
