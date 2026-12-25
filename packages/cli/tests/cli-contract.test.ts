import { spawn, spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseArgs, readCliVersion, runCli } from '../src/index'
import { parseInitArgs } from '../src/init'
import { runSourceCommand } from '../src/source'

const BIN = path.resolve(__dirname, '../bin/osnova.js')
const CATALOG_PATH = path.resolve(__dirname, '../../api-types/examples/catalog-document.json')
const PKG_VERSION = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8')).version as string

afterEach(() => {
  vi.restoreAllMocks()
})

describe('CLI argument parsing (node:util parseArgs)', () => {
  it('supports --flag=value across main commands and init', () => {
    const parsed = parseArgs(['typegen', `--catalog=${CATALOG_PATH}`, '--out=/tmp/out.ts', '--wait=15', '--revision=7'])
    expect(parsed.problem).toBeUndefined()
    expect(parsed.command).toBe('typegen')
    expect(parsed.catalog).toBe(CATALOG_PATH)
    expect(parsed.out).toBe('/tmp/out.ts')
    expect(parsed.wait).toBe('15')
    expect(parsed.revision).toBe('7')

    const init = parseInitArgs(['./my-app', '--catalog=abc', '--base-url=https://api.example.test', '--lang=uk', '--key=osn_pk_test'])
    expect(init.dir).toBe('./my-app')
    expect(init.catalog).toBe('abc')
    expect(init.baseUrl).toBe('https://api.example.test')
    expect(init.lang).toBe('uk')
    expect(init.key).toBe('osn_pk_test')
  })

  it('honors POSIX -- end-of-options terminator', async () => {
    const init = parseInitArgs(['--catalog=abc', '--', '-dash-dir'])
    expect(init.catalog).toBe('abc')
    expect(init.dir).toBe('-dash-dir')

    const dashHelp = parseArgs(['--', '--help'])
    expect(dashHelp.help).toBeUndefined()
    expect(dashHelp.command).toBe('--help')

    const extra = parseArgs(['typegen', '--catalog', CATALOG_PATH, '--stdout', '--', 'extra'])
    expect(extra.problem).toBe('unexpected argument')

    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const out = vi.spyOn(console, 'log').mockImplementation(() => {})
    const code = await runCli(['--', '--help'])
    expect(code).toBe(2)
    expect(err).toHaveBeenCalledWith('Unknown command: --help')
    expect(out).not.toHaveBeenCalled()
  })

  it('rejects unknown options and invalid boolean values without echoing secrets', () => {
    const secret = 'osn_sk_live_never_echo_this_value'
    const unknown = parseArgs(['push', `--bogus=${secret}`])
    expect(unknown.problem).toBe('unknown option --bogus')
    expect(unknown.problem).not.toContain(secret)

    const boolVal = parseArgs(['push', `--check=${secret}`])
    expect(boolVal.problem).toBe('--check does not take a value')
    expect(boolVal.problem).not.toContain(secret)

    const initUnknown = parseArgs(['init', `./app`, `--unknown=${secret}`])
    expect(initUnknown.problem).toBe('unknown option --unknown')
    expect(initUnknown.problem).not.toContain(secret)

    const missingVal = parseArgs(['typegen', '--catalog'])
    expect(missingVal.problem).toBe('--catalog needs a value')
  })

  it('supports -V and --version in source and built binary', async () => {
    expect(readCliVersion()).toBe(PKG_VERSION)

    const out = vi.spyOn(console, 'log').mockImplementation(() => {})
    expect(await runCli(['--version'])).toBe(0)
    expect(out).toHaveBeenLastCalledWith(PKG_VERSION)
    expect(await runCli(['-V'])).toBe(0)
    expect(out).toHaveBeenLastCalledWith(PKG_VERSION)

    const longRes = spawnSync(process.execPath, [BIN, '--version'], { encoding: 'utf8' })
    expect(longRes.status).toBe(0)
    expect(longRes.stdout.trim()).toBe(PKG_VERSION)
    expect(longRes.stderr).toBe('')

    const shortRes = spawnSync(process.execPath, [BIN, '-V'], { encoding: 'utf8' })
    expect(shortRes.status).toBe(0)
    expect(shortRes.stdout.trim()).toBe(PKG_VERSION)
    expect(shortRes.stderr).toBe('')
  })

  it('works with --flag=value end-to-end via bin/osnova.js', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'osnova-cli-flag-eq-'))
    const outPath = path.join(tmp, 'types.ts')
    try {
      const tg = spawnSync(process.execPath, [BIN, 'typegen', `--catalog=${CATALOG_PATH}`, `--out=${outPath}`], { encoding: 'utf8' })
      expect(tg.status).toBe(0)
      const ck = spawnSync(process.execPath, [BIN, 'check', `--catalog=${CATALOG_PATH}`, `--file=${outPath}`], { encoding: 'utf8' })
      expect(ck.status).toBe(0)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})

function runBin(args: string[]): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    const outChunks: Buffer[] = []
    const errChunks: Buffer[] = []
    child.stdout.on('data', (c: Buffer) => outChunks.push(c))
    child.stderr.on('data', (c: Buffer) => errChunks.push(c))
    child.on('error', reject)
    child.on('close', (status) => {
      resolve({
        status,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
      })
    })
  })
}

describe('CLI streams, process.exitCode, and unified exit codes', () => {
  it('writes piped stdout > 64 KiB without truncation when exiting cleanly', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'osnova-cli-big-'))
    const bigCatalog = path.join(tmp, 'big-catalog.json')
    const featureCount = 1400
    const doc = {
      features: Array.from({ length: featureCount }, (_, i) => ({
        idx: i,
        code: `feature_${String(i).padStart(4, '0')}_configuration_attribute`,
        options: [i * 2, i * 2 + 1],
      })),
      options: Array.from({ length: featureCount * 2 }, (_, i) => ({
        idx: i,
        code: `option_${String(i).padStart(4, '0')}_value`,
      })),
      regions: [{ code: 'EU' }],
      currencies: [{ code: 'EUR' }],
    }
    fs.writeFileSync(bigCatalog, JSON.stringify(doc), 'utf8')
    try {
      const res = spawnSync(process.execPath, [BIN, 'typegen', '--catalog', bigCatalog, '--stdout'], {
        encoding: 'utf8',
        maxBuffer: 1024 * 1024,
      })
      expect(res.status).toBe(0)
      expect(res.stderr).toBe('')
      expect(Buffer.byteLength(res.stdout, 'utf8')).toBeGreaterThan(64 * 1024)
      expect(res.stdout).toContain(`feature_${String(featureCount - 1).padStart(4, '0')}_configuration_attribute`)
      expect(res.stdout.endsWith("export type CurrencyCode =\n  | 'EUR';\n")).toBe(true)

      const jsonRes = spawnSync(process.execPath, [BIN, 'typegen', '--catalog', bigCatalog, '--stdout', '--json'], {
        encoding: 'utf8',
        maxBuffer: 1024 * 1024,
      })
      expect(jsonRes.status).toBe(0)
      expect(jsonRes.stderr).toBe('')
      expect(Buffer.byteLength(jsonRes.stdout, 'utf8')).toBeGreaterThan(64 * 1024)
      const parsed = JSON.parse(jsonRes.stdout.trim())
      expect(parsed).toMatchObject({ ok: true, command: 'typegen', catalog: bigCatalog })
      expect(parsed.content).toBe(res.stdout)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('routes errors and drift to stderr with empty stdout and unified exit codes 0/1/2/4', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'osnova-cli-codes-'))
    const badJson = path.join(tmp, 'bad.json')
    const typesFile = path.join(tmp, 'types.ts')
    fs.writeFileSync(badJson, '{not json', 'utf8')
    fs.writeFileSync(typesFile, '// drifted', 'utf8')

    // Local mock server returning HTTP 401
    const server = createServer((_req, res) => {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: 'UNAUTHORIZED', message: 'bad key' }))
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

    try {
      // Exit 2: missing required flag / unknown command / invalid local JSON
      const missingFlag = spawnSync(process.execPath, [BIN, 'typegen'], { encoding: 'utf8' })
      expect(missingFlag.status).toBe(2)
      expect(missingFlag.stdout).toBe('')
      expect(missingFlag.stderr).toContain('--catalog')

      const unknownCmd = spawnSync(process.execPath, [BIN, 'nope'], { encoding: 'utf8' })
      expect(unknownCmd.status).toBe(2)
      expect(unknownCmd.stdout).toBe('')
      expect(unknownCmd.stderr).toContain('Unknown command: nope')

      const invalidJson = spawnSync(process.execPath, [BIN, 'typegen', '--catalog', badJson, '--stdout'], { encoding: 'utf8' })
      expect(invalidJson.status).toBe(2)
      expect(invalidJson.stdout).toBe('')
      expect(invalidJson.stderr.length).toBeGreaterThan(0)

      // Exit 1: drift (Rule 110) and missing local types file
      const drift = spawnSync(process.execPath, [BIN, 'check', '--catalog', CATALOG_PATH, '--file', typesFile], { encoding: 'utf8' })
      expect(drift.status).toBe(1)
      expect(drift.stdout).toBe('')
      expect(drift.stderr).toContain('FAIL: drift detected')

      const missingFile = spawnSync(process.execPath, [BIN, 'check', '--catalog', CATALOG_PATH, '--file', path.join(tmp, 'missing.ts')], { encoding: 'utf8' })
      expect(missingFile.status).toBe(1)
      expect(missingFile.stdout).toBe('')
      expect(missingFile.stderr).toContain('does not exist')

      // Exit 4: HTTP 401 auth refused on typegen, check, init, pull, and readAttempt
      const tg401 = await runBin(['typegen', '--catalog', 'e5000000-0000-4000-8000-0000000000c1', '--base-url', baseUrl, '--stdout'])
      expect(tg401.status).toBe(4)
      expect(tg401.stdout).toBe('')
      expect(tg401.stderr.length).toBeGreaterThan(0)

      const ck401 = await runBin(['check', '--catalog', 'e5000000-0000-4000-8000-0000000000c1', '--base-url', baseUrl, '--file', typesFile])
      expect(ck401.status).toBe(4)
      expect(ck401.stdout).toBe('')

      const ck401Json = await runBin(['check', '--catalog', 'e5000000-0000-4000-8000-0000000000c1', '--base-url', baseUrl, '--file', typesFile, '--json'])
      expect(ck401Json.status).toBe(4)
      expect(ck401Json.stdout).toBe('')
      expect(JSON.parse(ck401Json.stderr.trim())).toMatchObject({ error: { code: 'AUTH_REFUSED' } })

      const init401 = await runBin(['init', path.join(tmp, 'new-app'), '--catalog', 'e5000000-0000-4000-8000-0000000000c1', '--base-url', baseUrl])
      expect(init401.status).toBe(4)
      expect(init401.stdout).toBe('')
      expect(init401.stderr.length).toBeGreaterThan(0)

      const out: string[] = []
      const err: string[] = []
      const src401 = await runSourceCommand(
        'pull',
        { catalog: 'e5000000-0000-4000-8000-0000000000c1', file: path.join(tmp, 'c.json') },
        {
          env: { OSNOVA_SUPABASE_URL: 'http://127.0.0.1:54321', OSNOVA_ANON_KEY: 'anon', OSNOVA_AUTHORING_KEY: 'osn_ak_secret' },
          fetch: (async () => new Response(JSON.stringify({ message: 'UNAUTHORIZED' }), { status: 401 })) as unknown as typeof fetch,
          log: (s) => out.push(s),
          error: (s) => err.push(s),
        },
      )
      expect(src401).toBe(4)
      expect(out).toEqual([])
      expect(err.join('\n')).toContain('authoring key was refused')
      expect(err.join('\n')).not.toContain('osn_ak_secret')

      const refreshOut: string[] = []
      const refreshErr: string[] = []
      const refresh401 = await runSourceCommand(
        'pull',
        { catalog: 'e5000000-0000-4000-8000-0000000000c1', file: path.join(tmp, 'c.json') },
        {
          env: { OSNOVA_SUPABASE_URL: 'http://127.0.0.1:54321', OSNOVA_ANON_KEY: 'anon', OSNOVA_REFRESH_TOKEN: 'rt_secret' },
          fetch: (async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 401 })) as unknown as typeof fetch,
          log: (s) => refreshOut.push(s),
          error: (s) => refreshErr.push(s),
        },
      )
      expect(refresh401).toBe(4)
      expect(refreshOut).toEqual([])
      expect(refreshErr.join('\n')).toContain('refresh token was refused')
      expect(refreshErr.join('\n')).not.toContain('rt_secret')
    } finally {
      await new Promise((done) => server.close(done))
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})

describe('CLI --json envelopes', () => {
  const CATALOG = '37c00000-0000-4000-8000-000000000001'
  const SECRET = 'osn_ak_live_super_secret_json_test'
  const SOURCE = { format: 1, currencies: ['UAH'], regions: ['UA'] }

  it('emits single parseable JSON objects for typegen and check (types) via bin/osnova.js', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'osnova-cli-json-'))
    const outPath = path.join(tmp, 'types.ts')
    try {
      const tg = await runBin(['typegen', '--catalog', CATALOG_PATH, '--out', outPath, '--stdout', '--json'])
      expect(tg.status).toBe(0)
      expect(tg.stderr).toBe('')
      const tgJson = JSON.parse(tg.stdout.trim())
      expect(tgJson).toMatchObject({ ok: true, command: 'typegen', catalog: CATALOG_PATH, out: outPath })
      expect(tgJson.content).toContain('export type FeatureCode =')

      const ckOk = await runBin(['check', '--catalog', CATALOG_PATH, '--file', outPath, '--json'])
      expect(ckOk.status).toBe(0)
      expect(ckOk.stderr).toBe('')
      expect(JSON.parse(ckOk.stdout.trim())).toMatchObject({ ok: true, command: 'check', mode: 'types', in_sync: true, file: outPath })

      fs.writeFileSync(outPath, '// drifted', 'utf8')
      const ckDrift = await runBin(['check', '--catalog', CATALOG_PATH, '--file', outPath, '--json'])
      expect(ckDrift.status).toBe(1)
      expect(ckDrift.stdout).toBe('')
      expect(JSON.parse(ckDrift.stderr.trim())).toMatchObject({ error: { code: 'DRIFT', message: expect.stringContaining('Drift detected') } })

      const badFlag = await runBin(['typegen', '--json', `--bogus=${SECRET}`])
      expect(badFlag.status).toBe(2)
      expect(badFlag.stdout).toBe('')
      expect(badFlag.stderr).not.toContain(SECRET)
      expect(JSON.parse(badFlag.stderr.trim())).toMatchObject({ error: { code: 'USAGE_ERROR', message: 'unknown option --bogus' } })

      const ver = await runBin(['--version', '--json'])
      expect(ver.status).toBe(0)
      expect(ver.stderr).toBe('')
      expect(JSON.parse(ver.stdout.trim())).toEqual({ version: PKG_VERSION })

      const unknownCmd = await runBin(['nope', '--json'])
      expect(unknownCmd.status).toBe(2)
      expect(unknownCmd.stdout).toBe('')
      expect(JSON.parse(unknownCmd.stderr.trim())).toMatchObject({ error: { code: 'USAGE_ERROR', message: 'Unknown command: nope' } })
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('emits single parseable JSON objects for pull, diff, push, check (authoring), and publish', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'osnova-cli-src-json-'))
    const file = path.join(tmp, 'catalog.json')
    const makeDeps = (responses: Array<() => Response | unknown>) => {
      const out: string[] = []
      const err: string[] = []
      const d = {
        env: { OSNOVA_SUPABASE_URL: 'http://127.0.0.1:54321', OSNOVA_ANON_KEY: 'anon', OSNOVA_AUTHORING_KEY: SECRET },
        fetch: (async () => {
          const next = responses.shift()
          if (!next) throw new Error('unexpected fetch')
          const r = next()
          return r instanceof Response ? r : new Response(JSON.stringify(r), { status: 200 })
        }) as unknown as typeof fetch,
        log: (s: string) => out.push(s),
        error: (s: string) => err.push(s),
        pause: async () => {},
      }
      return { d, out, err }
    }

    try {
      // pull success
      const pull = makeDeps([() => ({ draft_revision: 5, source: SOURCE })])
      expect(await runSourceCommand('pull', { catalog: CATALOG, file, json: true }, pull.d)).toBe(0)
      expect(pull.err).toEqual([])
      expect(pull.out).toHaveLength(1)
      expect(JSON.parse(pull.out[0]!)).toEqual({ ok: true, command: 'pull', catalog: CATALOG, file, draft_revision: 5 })

      // diff success
      const diffOk = makeDeps([() => ({ written: false, changed: true, draft_revision: 5, added: [{ kind: 'option', key: 'a/b' }], changed_items: [], removed: [], reordered: [], problems: [] })])
      expect(await runSourceCommand('diff', { catalog: CATALOG, file, json: true }, diffOk.d)).toBe(0)
      expect(diffOk.err).toEqual([])
      expect(diffOk.out).toHaveLength(1)
      expect(JSON.parse(diffOk.out[0]!)).toMatchObject({ ok: true, command: 'diff', changed: true, draft_revision: 5, problems: [] })

      // push --check success
      const pushCheck = makeDeps([() => ({ written: false, changed: true, draft_revision: 5, added: [], changed_items: [], removed: [], reordered: [], problems: [] })])
      expect(await runSourceCommand('push', { catalog: CATALOG, file, check: true, json: true }, pushCheck.d)).toBe(0)
      expect(pushCheck.err).toEqual([])
      expect(JSON.parse(pushCheck.out[0]!)).toMatchObject({ ok: true, command: 'push', check_only: true, written: false })

      // push write success
      const pushWrite = makeDeps([() => ({ written: true, changed: true, draft_revision: 6, added: [], changed_items: [], removed: [], reordered: [], problems: [] })])
      expect(await runSourceCommand('push', { catalog: CATALOG, file, json: true }, pushWrite.d)).toBe(0)
      expect(pushWrite.err).toEqual([])
      expect(JSON.parse(pushWrite.out[0]!)).toMatchObject({ ok: true, command: 'push', check_only: false, written: true, draft_revision: 6 })
      expect(fs.readFileSync(`${file}.revision`, 'utf8')).toBe('6\n')

      // push validation failure -> error JSON on stderr, nothing on stdout
      const pushFail = makeDeps([() => ({ written: false, changed: false, draft_revision: 6, problems: [{ code: 'SOURCE_STALE', pointer: '', message: 'stale' }], truncated: true })])
      expect(await runSourceCommand('push', { catalog: CATALOG, file, json: true }, pushFail.d)).toBe(1)
      expect(pushFail.out).toEqual([])
      expect(pushFail.err).toHaveLength(1)
      expect(JSON.parse(pushFail.err[0]!)).toMatchObject({ error: { code: 'VALIDATION_FAILED', truncated: true } })

      // check (authoring) success
      const ck = makeDeps([
        () => 'att-1',
        () => [{ id: 'att-1', catalog_id: CATALOG, mode: 'check', state: 'succeeded', version: 'v'.repeat(32), result: { problems: [] } }],
      ])
      expect(await runSourceCommand('check', { catalog: CATALOG, json: true }, ck.d)).toBe(0)
      expect(ck.err).toEqual([])
      expect(ck.out).toHaveLength(1)
      expect(JSON.parse(ck.out[0]!)).toMatchObject({ ok: true, command: 'check', mode: 'check', state: 'succeeded', version: 'v'.repeat(32) })

      // publish success with warning (kept inside JSON object on stdout, nothing on stderr)
      const pubOk = makeDeps([
        () => 'att-2',
        () => [{ id: 'att-2', catalog_id: CATALOG, mode: 'publish', state: 'succeeded', version: 'w'.repeat(32), result: { example_warnings: [{ code: 'EXAMPLE_PRICE_MISMATCH', message: 'warn' }] } }],
      ])
      expect(await runSourceCommand('publish', { catalog: CATALOG, json: true }, pubOk.d)).toBe(0)
      expect(pubOk.err).toEqual([])
      expect(pubOk.out).toHaveLength(1)
      expect(JSON.parse(pubOk.out[0]!)).toMatchObject({ ok: true, command: 'publish', mode: 'publish', warnings: [{ code: 'EXAMPLE_PRICE_MISMATCH', message: 'warn' }] })

      // publish 401 -> exit 4, AUTH_REFUSED on stderr, empty stdout, no secret
      const pub401 = makeDeps([() => new Response(JSON.stringify({ message: 'UNAUTHORIZED' }), { status: 401 })])
      expect(await runSourceCommand('publish', { catalog: CATALOG, json: true }, pub401.d)).toBe(4)
      expect(pub401.out).toEqual([])
      expect(pub401.err[0]).not.toContain(SECRET)
      expect(JSON.parse(pub401.err[0]!)).toMatchObject({ error: { code: 'AUTH_REFUSED' } })

      // publish rejected -> exit 1, VALIDATION_FAILED on stderr, empty stdout
      const pubRej = makeDeps([
        () => 'att-3',
        () => [{ id: 'att-3', catalog_id: CATALOG, mode: 'publish', state: 'rejected', problems_total: 1, result: { problems: [{ code: 'BAD_RULE', message: 'bad' }] } }],
      ])
      expect(await runSourceCommand('publish', { catalog: CATALOG, json: true }, pubRej.d)).toBe(1)
      expect(pubRej.out).toEqual([])
      expect(JSON.parse(pubRej.err[0]!)).toMatchObject({ error: { code: 'VALIDATION_FAILED', attempt_id: 'att-3' } })

      // push with invalid local JSON -> exit 2, INVALID_JSON on stderr, empty stdout
      const badFile = path.join(tmp, 'bad.json')
      fs.writeFileSync(badFile, '{bad', 'utf8')
      const pushBad = makeDeps([])
      expect(await runSourceCommand('push', { catalog: CATALOG, file: badFile, revision: '1', json: true }, pushBad.d)).toBe(2)
      expect(pushBad.out).toEqual([])
      expect(JSON.parse(pushBad.err[0]!)).toMatchObject({ error: { code: 'INVALID_JSON' } })
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
