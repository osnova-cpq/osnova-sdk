import { describe, expect, it, vi } from 'vitest'
import { createOsnova, HttpError, messageFor } from '../../src/index'

const CAT_ID = '3f2c4e1a-b07d-4c58-a61f-0a2b4d7c9e13'
const V1 = 'a'.repeat(32)
const V2 = 'b'.repeat(32)

const DOC_V1 = {
  schema_version: 1,
  features: [
    { idx: 0, code: 'size', name: 'Size', kind: 'single_choice', options: [0, 1] },
    { idx: 1, code: 'removed_feat', name: 'Legacy', kind: 'single_choice', options: [2] },
    { idx: 2, code: 'extras', name: 'Extras', kind: 'multi_choice', options: [3] },
  ],
  options: [
    { idx: 0, feature_idx: 0, code: 'small', name: 'Small' },
    { idx: 1, feature_idx: 0, code: 'medium', name: 'Medium' },
    { idx: 2, feature_idx: 1, code: 'legacy_opt', name: 'Legacy Opt' },
    { idx: 3, feature_idx: 2, code: 'cover', name: 'Cover' },
  ],
  numbers: [{ idx: 0, code: 'width', name: 'Width', scale: 0, required: false }],
  texts: [{ idx: 0, code: 'note', name: 'Note', form: 'line', max_length: 50, required: false, constraint_kind: 'none' }],
  price_lines: [],
  currencies: [{ code: 'EUR', decimals: 2 }],
  regions: [{ code: 'EU' }],
  rules: [],
  parts: [],
}

// Shifted dense indexes in V2 + removed_feat dropped
const DOC_V2 = {
  schema_version: 1,
  features: [
    { idx: 0, code: 'color', name: 'Color', kind: 'single_choice', options: [0] },
    { idx: 1, code: 'size', name: 'Size', kind: 'single_choice', options: [3, 4] },
    { idx: 2, code: 'extras', name: 'Extras', kind: 'multi_choice', options: [5] },
  ],
  options: [
    { idx: 0, feature_idx: 0, code: 'red', name: 'Red' },
    { idx: 3, feature_idx: 1, code: 'small', name: 'Small' },
    { idx: 4, feature_idx: 1, code: 'medium', name: 'Medium' },
    { idx: 5, feature_idx: 2, code: 'cover', name: 'Cover' },
  ],
  numbers: [
    { idx: 0, code: 'depth', name: 'Depth', scale: 0, required: false },
    { idx: 1, code: 'width', name: 'Width', scale: 0, required: false },
  ],
  texts: [
    { idx: 0, code: 'tag', name: 'Tag', form: 'line', max_length: 20, required: false, constraint_kind: 'none' },
    { idx: 1, code: 'note', name: 'Note', form: 'line', max_length: 50, required: false, constraint_kind: 'none' },
  ],
  price_lines: [],
  currencies: [{ code: 'EUR', decimals: 2 }],
  regions: [{ code: 'EU' }],
  rules: [],
  parts: [],
}

describe('SDK apiKey and session.rebase (T028)', () => {
  it('sends Authorization: Bearer on evaluate, document, and pointer calls and never on catalogs', async () => {
    const calls: Array<{ url: string; auth: string | null }> = []
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      calls.push({ url, auth: headers.get('authorization') })
      if (url.endsWith('/v1/catalogs')) {
        return new Response(JSON.stringify({ catalogs: [{ catalog_id: CAT_ID, name: 'Demo', version: V1 }] }), { status: 200 })
      }
      if (url.endsWith(`/v1/catalog/current/${CAT_ID}`)) {
        return new Response(JSON.stringify({ catalog_id: CAT_ID, version: V1 }), { status: 200 })
      }
      if (url.endsWith(`/v1/catalog/${V1}`)) {
        return new Response(JSON.stringify(DOC_V1), { status: 200 })
      }
      if (url.endsWith('/v1/evaluate')) {
        return new Response(JSON.stringify({ v: 1, ruleset_version: V1, status: 'valid', complete: true, can_finalize: true, domains: [], hidden: [], missing: [], notices: { entries: [] }, price: { currency: 'EUR', lines: [], recurring: [], total: 100 } }), { status: 200 })
      }
      return new Response('{}', { status: 404 })
    })

    const client = createOsnova({ baseUrl: 'https://edge.test', apiKey: 'osn_pk_live_testkey', fetch: fetchMock })
    await client.catalogs()
    const catalog = await client.catalog(CAT_ID)
    const session = catalog.session({ region: 'EU', currency: 'EUR' })
    await session.evaluate()

    expect(calls.find((c) => c.url.endsWith('/v1/catalogs'))?.auth).toBeNull()
    expect(calls.find((c) => c.url.endsWith(`/v1/catalog/current/${CAT_ID}`))?.auth).toBe('Bearer osn_pk_live_testkey')
    expect(calls.find((c) => c.url.endsWith(`/v1/catalog/${V1}`))?.auth).toBe('Bearer osn_pk_live_testkey')
    expect(calls.find((c) => c.url.endsWith('/v1/evaluate'))?.auth).toBe('Bearer osn_pk_live_testkey')
  })

  it('rebases answers by code on 404 UNKNOWN_RULESET and never sends old indexes', async () => {
    let pointerVersion = V1
    let failV1 = false
    const evalBodies: Array<Record<string, unknown>> = []
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith(`/v1/catalog/current/${CAT_ID}`)) {
        return new Response(JSON.stringify({ catalog_id: CAT_ID, version: pointerVersion }), { status: 200 })
      }
      if (url.endsWith(`/v1/catalog/${V1}`)) {
        return new Response(JSON.stringify(DOC_V1), { status: 200 })
      }
      if (url.endsWith(`/v1/catalog/${V2}`)) {
        return new Response(JSON.stringify(DOC_V2), { status: 200 })
      }
      if (url.endsWith('/v1/evaluate')) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        evalBodies.push(body)
        if (body['ruleset_version'] === V1 && failV1) {
          return new Response(JSON.stringify({ error: 'UNKNOWN_RULESET' }), { status: 404 })
        }
        return new Response(JSON.stringify({ v: 1, ruleset_version: body['ruleset_version'], status: 'valid', complete: true, can_finalize: true, domains: [], hidden: [], missing: [], notices: { entries: [] }, price: { currency: 'EUR', lines: [], recurring: [], total: 200 } }), { status: 200 })
      }
      return new Response('{}', { status: 404 })
    })

    const client = createOsnova({ baseUrl: 'https://edge.test', apiKey: 'osn_pk_live_testkey', fetch: fetchMock })
    const catalog = await client.catalog(CAT_ID)
    const session = catalog.session({
      region: 'EU',
      currency: 'EUR',
      initialAnswers: {
        size: 'medium',
        removed_feat: 'legacy_opt',
        extras: ['cover'],
        width: 42,
        note: 'hello',
      },
    })
    await session.finish('extras')

    // Now pointer advances to V2 and V1 is retired before evaluate runs
    pointerVersion = V2
    failV1 = true
    evalBodies.length = 0
    const config = await session.evaluate()
    expect(config.status).toBe('valid')
    expect(evalBodies).toHaveLength(2)
    // First attempt used V1 indexes: size=0->1, removed_feat=1->2, extras=2->3
    expect(evalBodies[0]).toMatchObject({ ruleset_version: V1 })
    // Second attempt used V2 indexes ONLY: size=1->4, extras=2->5, width=1->42, note=1->'hello', and NO removed_feat!
    expect(evalBodies[1]).toMatchObject({
      ruleset_version: V2,
      selections: [[1, 4], [2, 5]],
      finished: [2],
      numbers: [[1, 42]],
      texts: [[1, 'hello']],
    })
  })

  it('retries at most once on persistent 404/401', async () => {
    let evalCalls = 0
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith(`/v1/catalog/current/${CAT_ID}`)) {
        return new Response(JSON.stringify({ catalog_id: CAT_ID, version: V2 }), { status: 200 })
      }
      if (url.endsWith(`/v1/catalog/${V1}`)) return new Response(JSON.stringify(DOC_V1), { status: 200 })
      if (url.endsWith(`/v1/catalog/${V2}`)) return new Response(JSON.stringify(DOC_V2), { status: 200 })
      if (url.endsWith('/v1/evaluate')) {
        evalCalls++
        return new Response(JSON.stringify({ error: 'KEY_REVOKED' }), { status: 401 })
      }
      return new Response('{}', { status: 404 })
    })

    const client = createOsnova({ baseUrl: 'https://edge.test', fetch: fetchMock })
    const catalog = await client.catalog(V1)
    // Give catalog an id via pointer load:
    const catalogWithId = await client.catalog(CAT_ID)
    expect(catalog.version).toBe(V1)
    const session = catalogWithId.session({ region: 'EU', currency: 'EUR' })
    await expect(session.evaluate()).rejects.toBeInstanceOf(HttpError)
    expect(evalCalls).toBe(2) // 1 initial + 1 automatic retry
  })

  it('provides plain sentences for all new key/access error codes and degrades gracefully on unknown codes', () => {
    for (const code of ['KEY_REQUIRED', 'KEY_INVALID', 'KEY_REVOKED', 'KEY_EXPIRED', 'KEY_KIND_NOT_ALLOWED', 'ACCESS_UNAVAILABLE']) {
      const msg = messageFor(code)
      expect(msg.sentence.length).toBeGreaterThan(10)
      expect(msg.sentence).not.toBe('Something went wrong.')
    }
    const unknown = messageFor('FUTURE_UNSEEN_CODE')
    expect(unknown.sentence).toBe('Something went wrong.')
  })
})
