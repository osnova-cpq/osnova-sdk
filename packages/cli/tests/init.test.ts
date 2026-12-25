import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { runCli } from '../src/index'

const CLI_ROOT = path.resolve(__dirname, '..')
const REPO = path.resolve(CLI_ROOT, '../..')
const CACHE = path.join(CLI_ROOT, 'node_modules', '.cache', 'osnova-init-test')
const CATALOG = 'e5000000-0000-4000-8000-0000000000c1'
const VERSION = '557e5c05a0ff07dd3a65f6a28d724df5'
const DOC = JSON.parse(fs.readFileSync(path.join(REPO, 'packages/api-types/examples/catalog-document.json'), 'utf8'))

const TREE = [
  '.env.local',
  '.gitignore',
  'README.md',
  'index.html',
  'package.json',
  'src/Configurator.tsx',
  'src/catalog-types.ts',
  'src/main.tsx',
  'src/strings.ts',
  'src/vite-env.d.ts',
  'tsconfig.json',
  'vite.config.ts',
]

let server: Server
let baseUrl = ''
let document: unknown = DOC
let status = 200
let seen: { method: string; url: string; auth: string | undefined }[] = []
let output: string[] = []
let tmp = ''
const env = { base: process.env.OSNOVA_BASE_URL, key: process.env.OSNOVA_API_KEY }
const cwd = process.cwd()

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ method: req.method ?? '', url: req.url ?? '', auth: req.headers.authorization })
    const body =
      req.url === `/v1/catalog/current/${CATALOG}`
        ? { catalog_id: CATALOG, version: VERSION, published_at: '2026-12-06T11:40:02Z' }
        : req.url === `/v1/catalog/${VERSION}`
          ? document
          : null
    if (status !== 200 || body === null) {
      res.writeHead(status === 200 ? 404 : status, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { code: 'NO_CURRENT_VERSION' } }))
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  await new Promise((done) => server.close(done))
  fs.rmSync(CACHE, { recursive: true, force: true })
})

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'osnova-init-'))
  document = DOC
  status = 200
  seen = []
  output = []
  delete process.env.OSNOVA_BASE_URL
  delete process.env.OSNOVA_API_KEY
  for (const method of ['log', 'error', 'warn'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void output.push(args.join(' ')))
  }
})

afterEach(() => {
  vi.restoreAllMocks()
  process.chdir(cwd)
  fs.rmSync(tmp, { recursive: true, force: true })
  if (env.base === undefined) delete process.env.OSNOVA_BASE_URL
  else process.env.OSNOVA_BASE_URL = env.base
  if (env.key === undefined) delete process.env.OSNOVA_API_KEY
  else process.env.OSNOVA_API_KEY = env.key
})

function files(dir: string, base = dir): string[] {
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name))]))
    .sort()
}

const read = (dir: string, file: string) => fs.readFileSync(path.join(dir, file), 'utf8')
const init = (dir: string, ...more: string[]) => runCli(['init', dir, '--catalog', CATALOG, '--base-url', baseUrl, ...more])

describe('osnova init', () => {
  it('writes exactly the contract tree, asking only for the pointer and the document', async () => {
    process.env.OSNOVA_API_KEY = 'osn_sk_live_secretsecretsecret'
    const dir = path.join(tmp, 'shop')
    expect(await init(dir)).toBe(0)

    expect(files(dir)).toEqual(TREE)
    for (const f of TREE) expect(read(dir, f)).not.toContain('osn_sk_')
    expect(seen).toEqual([
      { method: 'GET', url: `/v1/catalog/current/${CATALOG}`, auth: undefined },
      { method: 'GET', url: `/v1/catalog/${VERSION}`, auth: undefined },
    ])
    expect(read(dir, '.env.local')).toBe(
      `VITE_OSNOVA_BASE_URL=${baseUrl}\nVITE_OSNOVA_CATALOG_ID=${CATALOG}\nVITE_OSNOVA_REGION=EU\nVITE_OSNOVA_CURRENCY=EUR\n`,
    )
    expect(read(dir, '.gitignore').split('\n')).toEqual(expect.arrayContaining(['.env.local', 'node_modules', 'dist']))
    expect(read(dir, 'src/catalog-types.ts')).toContain("export type CurrencyCode =\n  | 'EUR';")
    expect(output.join('\n')).not.toContain('osn_sk_')
  })

  it('leaves fetch to the client in the generated entry file', async () => {
    const dir = path.join(tmp, 'shop')
    expect(await init(dir)).toBe(0)
    expect(read(dir, 'src/main.tsx')).not.toContain('fetch')
  })

  it('pins the @osnova-cpq packages to the workspace versions', async () => {
    const dir = path.join(tmp, 'shop')
    expect(await init(dir)).toBe(0)
    const pkg = JSON.parse(read(dir, 'package.json'))
    const all = { ...pkg.dependencies, ...pkg.devDependencies } as Record<string, string>
    const ours = Object.keys(all).filter((n) => n.startsWith('@osnova-cpq/'))
    expect(ours.sort()).toEqual(['@osnova-cpq/client', '@osnova-cpq/client-react'])
    for (const name of ours) {
      const local = JSON.parse(fs.readFileSync(path.join(REPO, 'packages', name.split('/')[1]!, 'package.json'), 'utf8'))
      expect(all[name]).toBe(`^${local.version}`)
    }
  })

  it('gives in its README a typegen command that runs as written', async () => {
    const dir = path.join(tmp, 'shop')
    expect(await init(dir)).toBe(0)
    const types = read(dir, 'src/catalog-types.ts')
    const readme = read(dir, 'README.md')
    const command = /npx @osnova-cpq\/cli (typegen [^`\n]+)/.exec(readme)?.[1]
    expect(command).toBe(`typegen --catalog ${CATALOG} --base-url ${baseUrl} --out src/catalog-types.ts`)
    expect(readme).toContain('OSNOVA_API_KEY')
    fs.rmSync(path.join(dir, 'src/catalog-types.ts'))
    process.chdir(dir)
    expect(await runCli(command!.split(' '))).toBe(0)
    expect(read(dir, 'src/catalog-types.ts')).toBe(types)
  })

  it('writes a publishable key from --key and sends it', async () => {
    const dir = path.join(tmp, 'shop')
    expect(await init(dir, '--key', 'osn_pk_test_abc234')).toBe(0)
    expect(read(dir, '.env.local')).toContain('VITE_OSNOVA_KEY=osn_pk_test_abc234\n')
    expect(seen.map((r) => r.auth)).toEqual(['Bearer osn_pk_test_abc234', 'Bearer osn_pk_test_abc234'])
    for (const f of TREE.filter((f) => f !== '.env.local')) expect(read(dir, f)).not.toContain('osn_pk_test_abc234')
    expect(output.join('\n')).not.toContain('osn_pk_test_abc234')
  })

  it('uses OSNOVA_API_KEY and OSNOVA_BASE_URL when the key is publishable', async () => {
    process.env.OSNOVA_API_KEY = 'osn_pk_test_fromenv'
    process.env.OSNOVA_BASE_URL = `${baseUrl}/`
    const dir = path.join(tmp, 'shop')
    expect(await runCli(['init', dir, '-c', CATALOG])).toBe(0)
    expect(read(dir, '.env.local')).toContain(`VITE_OSNOVA_BASE_URL=${baseUrl}\n`)
    expect(read(dir, '.env.local')).toContain('VITE_OSNOVA_KEY=osn_pk_test_fromenv\n')
    expect(seen[0]!.auth).toBe('Bearer osn_pk_test_fromenv')
  })

  it.each([
    'osn_sk_live_topsecret',
    'sk_something_topsecret',
    'osn_pk_top secret',
    'osn_pk_top"secret',
    "osn_pk_top'secret",
    'osn_pk_top#secret',
    'osn_pk_topsecret\n',
    'osn_pk_',
  ])('refuses the key %j without printing it or writing anything', async (key) => {
    const dir = path.join(tmp, 'shop')
    expect(await init(dir, '--key', key)).toBe(2)
    expect(fs.existsSync(dir)).toBe(false)
    expect(seen).toEqual([])
    expect(output.join('\n')).toContain('--key')
    expect(output.join('\n')).not.toContain('topsecret')
    expect(output.join('\n')).not.toContain('top secret')
    if (key.length > 8) expect(output.join('\n')).not.toContain(key)
  })

  const ok = () => ['--catalog', CATALOG, '--base-url', baseUrl]
  it.each([
    ['a catalog that is not a UUID', () => ['--catalog', VERSION, '--base-url', baseUrl]],
    ['no catalog', () => ['--base-url', baseUrl]],
    ['no base URL anywhere', () => ['--catalog', CATALOG]],
    ['a base URL that is not http(s)', () => ['--catalog', CATALOG, '--base-url', 'ftp://api.example.test']],
    ['a base URL that is not a URL', () => ['--catalog', CATALOG, '--base-url', 'api example']],
    ['a base URL with a fragment', () => ['--catalog', CATALOG, '--base-url', 'http://a.test/#x']],
    ['an unknown language', () => [...ok(), '--lang', 'de']],
    ['--catalog without a value', () => ['--base-url', baseUrl, '--catalog']],
    ['--base-url without a value', () => ['--catalog', CATALOG, '--base-url']],
    ['--lang without a value', () => [...ok(), '--lang']],
    ['--key without a value', () => [...ok(), '--key']],
    ['--key followed by another flag', () => ['--key', '--catalog', CATALOG, '--base-url', baseUrl]],
    ['an unknown flag', () => [...ok(), '--bogus=osn_sk_topsecret']],
    ['a secret key passed via --key=', () => [...ok(), '--key=osn_sk_topsecret']],
    ['a second positional', () => ['other', ...ok()]],
  ])('refuses %s and writes nothing', async (_what, args) => {
    const dir = path.join(tmp, 'shop')
    expect(await runCli(['init', dir, ...args()])).toBe(2)
    expect(fs.existsSync(dir)).toBe(false)
    expect(seen).toEqual([])
    expect(output.join('\n')).toMatch(/init/)
    expect(output.join('\n')).not.toContain('topsecret')
  })

  it('refuses a folder that is not empty and changes nothing in it', async () => {
    fs.writeFileSync(path.join(tmp, 'package.json'), '{"mine":true}')
    expect(await init(tmp)).toBe(1)
    expect(files(tmp)).toEqual(['package.json'])
    expect(read(tmp, 'package.json')).toBe('{"mine":true}')
    expect(seen).toEqual([])
  })

  it('refuses a target that is a file', async () => {
    const file = path.join(tmp, 'taken')
    fs.writeFileSync(file, 'x')
    expect(await init(file)).toBe(1)
    expect(fs.readFileSync(file, 'utf8')).toBe('x')
  })

  it('accepts a folder that holds only .git, and the current folder when no folder is named', async () => {
    fs.mkdirSync(path.join(tmp, '.git'))
    process.chdir(tmp)
    expect(await runCli(['init', '--catalog', CATALOG, '--base-url', baseUrl])).toBe(0)
    expect(files(tmp)).toEqual(TREE)
  })

  it('writes nothing when the catalog cannot be fetched', async () => {
    status = 404
    const dir = path.join(tmp, 'shop')
    expect(await init(dir)).toBe(1)
    expect(fs.existsSync(dir)).toBe(false)
    expect(output.join('\n')).toContain('init failed')
  })

  it.each(['regions', 'currencies'])('writes nothing when the document has no %s', async (member) => {
    document = { ...DOC, [member]: [] }
    const dir = path.join(tmp, 'shop')
    expect(await init(dir)).toBe(1)
    expect(fs.existsSync(dir)).toBe(false)
    expect(output.join('\n')).toMatch(/region.*currency|currency.*region/)
  })

  it.each(['My Shop (v2)', 'Мій магазин', '.hidden_ DIR'])('gives the folder %j a valid package name', async (name) => {
    const dir = path.join(tmp, name)
    expect(await init(dir)).toBe(0)
    expect(JSON.parse(read(dir, 'package.json')).name).toMatch(/^[a-z0-9][a-z0-9._-]{0,213}$/)
  })

  it('writes no English sentence into the Ukrainian project', async () => {
    const dir = path.join(tmp, 'shop')
    expect(await init(dir, '--lang', 'uk')).toBe(0)
    const literals = [...read(dir, 'src/strings.ts').matchAll(/(?<![\w-])(['`])((?:\\.|(?!\1)[^\\\n])*)\1/g)]
      .map((m) => m[2]!.replace(/\$\{[^}]*\}/g, ''))
      .filter((s) => !s.startsWith('@osnova-cpq/') && !['uk', 'long', 'short'].includes(s) && !/^[A-Z_]+$/.test(s))
    expect(literals.length).toBeGreaterThan(10)
    for (const s of literals) expect(s).not.toMatch(/[A-Za-z]{2}/)
    expect(read(dir, 'index.html')).toContain('<html lang="uk">')
    expect(read(dir, 'index.html').match(/<title>(.*)<\/title>/)![1]).not.toMatch(/[A-Za-z]/)
  })

  it.each(['en', 'uk'])(
    'writes a %s project that typechecks and builds',
    async (lang) => {
      const dir = path.join(CACHE, lang)
      fs.rmSync(dir, { recursive: true, force: true })
      expect(await init(dir, '--lang', lang, '--key', 'osn_pk_test_abc234')).toBe(0)
      for (const [bin, args] of [
        ['tsc', ['--noEmit']],
        ['vite', ['build', '--logLevel', 'error']],
      ] as const) {
        const run = spawnSync(path.join(REPO, 'node_modules', '.bin', bin), [...args], {
          cwd: dir,
          encoding: 'utf8',
          env: { ...process.env, NODE_ENV: 'production' },
        })
        expect(`${bin}: ${run.stdout}${run.stderr}`).toBe(`${bin}: `)
        expect(run.status).toBe(0)
      }
      expect(fs.existsSync(path.join(dir, 'dist', 'index.html'))).toBe(true)
    },
    120_000,
  )

  it('lists init in the usage text', async () => {
    expect(await runCli(['--help'])).toBe(0)
    expect(output.join('\n')).toContain('osnova init')
  })
})
