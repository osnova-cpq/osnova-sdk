// Feature 037: osnova pull / diff / push of a catalog source file (fetch mocked).
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { runSourceCommand, type SourceDeps } from '../src/source'

const CATALOG = '37c00000-0000-4000-8000-000000000001'
const SECRET = 'session-token-that-must-never-print'
const SOURCE = { regions: ['UA'], format: 1, currencies: ['UAH'] }

function deps(responses: Array<(url: string, body: unknown) => unknown>, env: Record<string, string> = {}) {
  const out: string[] = []
  const calls: Array<{ url: string; body: unknown; headers: Headers }> = []
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ url, body, headers: new Headers(init?.headers) })
    const next = responses.shift()
    if (!next) throw new Error('unexpected call ' + url)
    const r = next(url, body)
    return r instanceof Response ? r : new Response(JSON.stringify(r), { status: 200 })
  })
  const d: SourceDeps = {
    fetch: fetch as unknown as typeof globalThis.fetch,
    env: { OSNOVA_SUPABASE_URL: 'http://127.0.0.1:54321', OSNOVA_ANON_KEY: 'anon', OSNOVA_SESSION: SECRET, ...env },
    log: (s) => out.push(s),
  }
  return { d, out, calls }
}

const dir = () => mkdtempSync(join(tmpdir(), 'osnova-src-'))

describe('osnova pull', () => {
  it('writes the canonical file and its revision, the same bytes twice', async () => {
    const f = join(dir(), 'catalog.json')
    const { d, calls } = deps([() => ({ draft_revision: 4, source: SOURCE }), () => ({ draft_revision: 4, source: SOURCE })])
    expect(await runSourceCommand('pull', { catalog: CATALOG, file: f }, d)).toBe(0)
    const first = readFileSync(f, 'utf8')
    expect(first).toBe('{\n  "format": 1,\n  "currencies": [\n    "UAH"\n  ],\n  "regions": [\n    "UA"\n  ]\n}\n')
    expect(readFileSync(f + '.revision', 'utf8')).toBe('4\n')
    expect(await runSourceCommand('pull', { catalog: CATALOG, file: f }, d)).toBe(0)
    expect(readFileSync(f, 'utf8')).toBe(first)
    expect(calls[0]!.url).toBe('http://127.0.0.1:54321/rest/v1/rpc/export_catalog_source')
    expect(calls[0]!.headers.get('authorization')).toBe(`Bearer ${SECRET}`)
  })
})

describe('osnova pull with formulas (feature 038)', () => {
  it('writes the formula members after the others, in the schema order, the same bytes twice', async () => {
    const f = join(dir(), 'catalog.json')
    const formulas = {
      // deliberately out of order: the writer orders members and the members inside them
      formulas: [{ shown: true, expression: 'width * height / 1000000', scale: 2, name: 'Area', code: 'area' }],
      properties: [{ values: { b: '90', a: '70' }, scale: 0, name: 'Depth', code: 'depth', feature: 'profile' }],
      rate_prices: [{ rates: { UAH: '215000000000' }, formula: 'area', name: 'Glazing', code: 'glazing' }],
      format: 1,
    }
    const { d } = deps([() => ({ draft_revision: 4, source: formulas }), () => ({ draft_revision: 4, source: formulas })])
    expect(await runSourceCommand('pull', { catalog: CATALOG, file: f }, d)).toBe(0)
    const text = readFileSync(f, 'utf8')
    const doc = JSON.parse(text)
    expect(Object.keys(doc)).toEqual(['format', 'properties', 'formulas', 'rate_prices'])
    expect(Object.keys(doc.formulas[0])).toEqual(['code', 'name', 'scale', 'expression', 'shown'])
    expect(Object.keys(doc.properties[0].values)).toEqual(['a', 'b'])
    expect(await runSourceCommand('pull', { catalog: CATALOG, file: f }, d)).toBe(0)
    expect(readFileSync(f, 'utf8')).toBe(text)
  })
})

describe('osnova diff and push', () => {
  const result = (over: Record<string, unknown> = {}) => ({ written: false, changed: true, draft_revision: 4, added: [{ kind: 'option', key: 'size/xl', pointer: '/features/0/options/2' }],
    changed_items: [{ kind: 'price', key: 'base', pointer: '/prices/0' }], removed: [], reordered: [], problems: [], ...over })

  it('diff checks and prints the change list', async () => {
    const f = join(dir(), 'catalog.json'); writeFileSync(f, JSON.stringify(SOURCE)); writeFileSync(f + '.revision', '4\n')
    const { d, out, calls } = deps([() => result()])
    expect(await runSourceCommand('diff', { catalog: CATALOG, file: f }, d)).toBe(0)
    expect(calls[0]!.body).toEqual({ catalog: CATALOG, source: SOURCE, expected_revision: 4, check_only: true })
    expect(out.join('\n')).toContain('+ option size/xl')
    expect(out.join('\n')).toContain('~ price base')
  })

  it('push --check writes nothing; push writes and moves the revision', async () => {
    const f = join(dir(), 'catalog.json'); writeFileSync(f, JSON.stringify(SOURCE)); writeFileSync(f + '.revision', '4\n')
    const { d, calls } = deps([() => result(), () => result({ written: true, draft_revision: 9 })])
    expect(await runSourceCommand('push', { catalog: CATALOG, file: f, check: true }, d)).toBe(0)
    expect((calls[0]!.body as { check_only: boolean }).check_only).toBe(true)
    expect(readFileSync(f + '.revision', 'utf8')).toBe('4\n')
    expect(await runSourceCommand('push', { catalog: CATALOG, file: f }, d)).toBe(0)
    expect((calls[1]!.body as { check_only: boolean }).check_only).toBe(false)
    expect(readFileSync(f + '.revision', 'utf8')).toBe('9\n')
  })

  it('problems and a stale revision exit 1 with pointer sentences; --revision overrides the sidecar', async () => {
    const f = join(dir(), 'catalog.json'); writeFileSync(f, JSON.stringify(SOURCE))
    const { d, out, calls } = deps([() => result({ changed: false, problems: [{ code: 'SOURCE_STALE', pointer: '', message: 'The catalog changed since you exported it.' }] })])
    expect(await runSourceCommand('push', { catalog: CATALOG, file: f, revision: '3' }, d)).toBe(1)
    expect((calls[0]!.body as { expected_revision: number }).expected_revision).toBe(3)
    expect(out.join('\n')).toContain('SOURCE_STALE')
  })

  it('a refresh token is exchanged once; no token is ever printed', async () => {
    const f = join(dir(), 'catalog.json')
    const { d, out, calls } = deps(
      [() => ({ access_token: SECRET, refresh_token: 'next' }), () => ({ draft_revision: 1, source: SOURCE })],
      { OSNOVA_SESSION: '', OSNOVA_REFRESH_TOKEN: 'refresh-token-secret' },
    )
    expect(await runSourceCommand('pull', { catalog: CATALOG, file: f }, d)).toBe(0)
    expect(calls[0]!.url).toBe('http://127.0.0.1:54321/auth/v1/token?grant_type=refresh_token')
    expect(calls[0]!.body).toEqual({ refresh_token: 'refresh-token-secret' })
    expect(out.join('\n')).not.toContain(SECRET)
    expect(out.join('\n')).not.toContain('refresh-token-secret')
  })

  it('usage and credential errors exit 2', async () => {
    const { d } = deps([], { OSNOVA_SESSION: '' })
    expect(await runSourceCommand('pull', { catalog: CATALOG, file: 'x.json' }, d)).toBe(2)
    expect(await runSourceCommand('pull', { file: 'x.json' }, deps([]).d)).toBe(2)
  })
})

describe('OSNOVA_AUTHORING_KEY (Package S2 #4)', () => {
  const AK = 'osn_ak_live_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa123456'

  it('pull, diff, push, check, and publish use authoring RPCs and never print the key', async () => {
    const f = join(dir(), 'catalog.json')
    const { d, out, calls } = deps(
      [
        () => ({ draft_revision: 1, source: SOURCE }),
        () => ({ written: false, changed: true, draft_revision: 1, added: [], changed_items: [], removed: [], reordered: [], problems: [] }),
        () => ({ written: true, changed: true, draft_revision: 2, added: [], changed_items: [], removed: [], reordered: [], problems: [] }),
        () => 'att-check-1',
        () => [{ id: 'att-check-1', catalog_id: CATALOG, mode: 'check', state: 'queued', version: null, result: null }],
        () => [{ id: 'att-check-1', catalog_id: CATALOG, mode: 'check', state: 'succeeded', version: 'a'.repeat(32), result: { problems: [] } }],
        () => 'att-pub-1',
        () => [{ id: 'att-pub-1', catalog_id: CATALOG, mode: 'publish', state: 'succeeded', version: 'b'.repeat(32), result: { problems: [] } }],
      ],
      { OSNOVA_SESSION: '', OSNOVA_AUTHORING_KEY: AK },
    )
    d.pause = async () => {}

    expect(await runSourceCommand('pull', { catalog: CATALOG, file: f }, d)).toBe(0)
    expect(await runSourceCommand('diff', { catalog: CATALOG, file: f }, d)).toBe(0)
    expect(await runSourceCommand('push', { catalog: CATALOG, file: f }, d)).toBe(0)
    expect(await runSourceCommand('check', { catalog: CATALOG }, d)).toBe(0)
    expect(await runSourceCommand('publish', { catalog: CATALOG }, d)).toBe(0)

    expect(calls[0]!.url).toBe('http://127.0.0.1:54321/rest/v1/rpc/authoring_export_catalog_source')
    expect(calls[0]!.headers.get('authorization')).toBeNull()
    expect(calls[0]!.body).toEqual({ raw_key: AK, catalog: CATALOG })

    expect(calls[1]!.url).toBe('http://127.0.0.1:54321/rest/v1/rpc/authoring_import_catalog_source')
    expect((calls[1]!.body as Record<string, unknown>).check_only).toBe(true)

    expect(calls[2]!.url).toBe('http://127.0.0.1:54321/rest/v1/rpc/authoring_import_catalog_source')
    expect((calls[2]!.body as Record<string, unknown>).check_only).toBe(false)

    expect(calls[3]!.url).toBe('http://127.0.0.1:54321/rest/v1/rpc/authoring_request_publish')
    expect(calls[3]!.body).toEqual({ raw_key: AK, catalog: CATALOG, mode: 'check' })

    expect(calls[4]!.url).toBe('http://127.0.0.1:54321/rest/v1/rpc/authoring_get_publish_attempt')
    expect(calls[6]!.body).toEqual({ raw_key: AK, catalog: CATALOG, mode: 'publish' })

    expect(out.join('\n')).toContain('Check passed')
    expect(out.join('\n')).toContain('Published')
    expect(out.join('\n')).not.toContain(AK)
  })

  it('pushes and publishes twice in a row with the same authoring key', async () => {
    const f = join(dir(), 'catalog.json')
    writeFileSync(f, JSON.stringify(SOURCE))
    writeFileSync(f + '.revision', '1\n')
    const { d, out } = deps(
      [
        () => ({ written: true, changed: true, draft_revision: 2, added: [], changed_items: [], removed: [], reordered: [], problems: [] }),
        () => 'att-1',
        () => [{ id: 'att-1', catalog_id: CATALOG, mode: 'publish', state: 'succeeded', version: '1'.repeat(32), result: { problems: [] } }],
        () => ({ written: true, changed: true, draft_revision: 3, added: [], changed_items: [], removed: [], reordered: [], problems: [] }),
        () => 'att-2',
        () => [{ id: 'att-2', catalog_id: CATALOG, mode: 'publish', state: 'succeeded', version: '2'.repeat(32), result: { problems: [] } }],
      ],
      { OSNOVA_SESSION: '', OSNOVA_AUTHORING_KEY: AK },
    )
    d.pause = async () => {}

    expect(await runSourceCommand('push', { catalog: CATALOG, file: f }, d)).toBe(0)
    expect(await runSourceCommand('publish', { catalog: CATALOG }, d)).toBe(0)
    expect(await runSourceCommand('push', { catalog: CATALOG, file: f }, d)).toBe(0)
    expect(await runSourceCommand('publish', { catalog: CATALOG }, d)).toBe(0)
    expect(readFileSync(f + '.revision', 'utf8')).toBe('3\n')
    expect(out.join('\n')).not.toContain(AK)
  })

  it('write-scoped key is refused publish and key is never printed on error', async () => {
    const { d, out } = deps(
      [() => new Response(JSON.stringify({ message: 'AUTHORING_KEY_SCOPE_INSUFFICIENT' }), { status: 400 })],
      { OSNOVA_SESSION: '', OSNOVA_AUTHORING_KEY: AK },
    )
    expect(await runSourceCommand('publish', { catalog: CATALOG }, d)).toBe(1)
    expect(out.join('\n')).toContain('AUTHORING_KEY_SCOPE_INSUFFICIENT')
    expect(out.join('\n')).not.toContain(AK)
  })

  it('failing control example rejects publish and check with authoring key and prints problem details (Package S4)', async () => {
    const rejectedAttempt = (mode: 'publish' | 'check') => [{
      id: `att-${mode}-ex`,
      catalog_id: CATALOG,
      mode,
      state: 'rejected',
      version: null,
      problems_total: 1,
      result: {
        status: 'problems',
        problems: [{
          code: 'EXAMPLE_PRICE_MISMATCH',
          kind: 'example',
          item: 'Base oak chair',
          message: 'Example "Base oak chair" expected total 450000 UAH (minor units), got 499000.',
        }],
      },
    }]
    const { d, out } = deps(
      [
        () => 'att-publish-ex',
        () => rejectedAttempt('publish'),
        () => 'att-check-ex',
        () => rejectedAttempt('check'),
      ],
      { OSNOVA_SESSION: '', OSNOVA_AUTHORING_KEY: AK },
    )
    d.pause = async () => {}

    expect(await runSourceCommand('publish', { catalog: CATALOG }, d)).toBe(1)
    expect(await runSourceCommand('check', { catalog: CATALOG }, d)).toBe(1)
    expect(out.join('\n')).toContain('EXAMPLE_PRICE_MISMATCH (Base oak chair): Example "Base oak chair" expected total 450000 UAH (minor units), got 499000.')
    expect(out.join('\n')).not.toContain(AK)
  })

  it('publish with example_warnings on rollback prints warnings and exits 0 (Package S4b)', async () => {
    const { d, out } = deps(
      [
        () => 'att-rb-warn',
        () => [{
          id: 'att-rb-warn',
          catalog_id: CATALOG,
          mode: 'publish',
          state: 'succeeded',
          version: 'a'.repeat(32),
          problems_total: 0,
          result: {
            status: 'published',
            example_warnings: [{
              code: 'EXAMPLE_PRICE_MISMATCH',
              kind: 'example',
              item: 'v2 price check',
              message: 'Example "v2 price check" expected total 12500 EUR (minor units), got 10500.',
            }],
          },
        }],
      ],
      { OSNOVA_SESSION: '', OSNOVA_AUTHORING_KEY: AK },
    )
    d.pause = async () => {}

    expect(await runSourceCommand('publish', { catalog: CATALOG }, d)).toBe(0)
    expect(out.join('\n')).toContain(`Published (version ${'a'.repeat(32)}).`)
    expect(out.join('\n')).toContain('Warning: EXAMPLE_PRICE_MISMATCH (v2 price check): Example "v2 price check" expected total 12500 EUR (minor units), got 10500.')
  })

  it('session variables still work for check and publish', async () => {
    const { d, calls } = deps([
      () => 'att-sess-1',
      () => [{ id: 'att-sess-1', catalog_id: CATALOG, mode: 'publish', state: 'succeeded', version: 'c'.repeat(32), result: { problems: [] } }],
    ])
    d.pause = async () => {}
    expect(await runSourceCommand('publish', { catalog: CATALOG }, d)).toBe(0)
    expect(calls[0]!.url).toBe('http://127.0.0.1:54321/rest/v1/rpc/request_publish')
    expect(calls[0]!.headers.get('authorization')).toBe(`Bearer ${SECRET}`)
    expect(calls[1]!.url).toContain('/rest/v1/publish_attempts?id=eq.att-sess-1')
  })
})
