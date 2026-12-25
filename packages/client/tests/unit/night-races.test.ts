// Answers, resets and versions that cross each other, and replies whose body never ends.
import { describe, expect, it, vi } from 'vitest'
import sampleDoc from '../../../api-types/examples/catalog-document.json' with { type: 'json' }
import { Catalog, CatalogManager } from '../../src/catalog'
import { AbortError, ContractError, InvalidAnswerError, NetworkError } from '../../src/errors'
import { requestQuote } from '../../src/quoteRequest'
import { Transport } from '../../src/transport'

const ID = 'c0000000-0000-0000-0000-000000000001'
const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 })
const valid = { v: 1, ruleset_version: 'rv-1', status: 'valid', complete: true, can_finalize: true, domains: [], defaults_applied: [], notices: { entries: [], truncated: false }, nested: [] }

function session() {
  const bodies: any[] = []
  const post = vi.fn(async (_p: string, body: any) => (bodies.push(body), valid))
  const catalog = new Catalog(sampleDoc as any, 'rv-1', 'http://a.test', undefined, { post } as unknown as Transport)
  return { s: catalog.session({ region: 'EU', currency: 'EUR' }), bodies }
}

/** A reply whose headers arrive and whose body never does; it ends only with the request's signal. */
const stalled = (init?: RequestInit) =>
  new Response(new ReadableStream({ start: (c) => init?.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError'))) }), { status: 200 })

describe('a reset and the answers given before it', () => {
  it('an answer given just before a full reset does not come back', async () => {
    const { s, bodies } = session()
    const a = s.answer({ size: 'small' })
    const r = s.reset()
    await Promise.all([a, r])
    expect(bodies.at(-1).selections).toEqual([])
  })

  it('a debounced answer does not come back after a full reset, and its caller is settled', async () => {
    const { s, bodies } = session()
    const a = s.answer({ size: 'small' }, { debounceMs: 20 })
    await Promise.all([s.reset(), a])
    await new Promise((r) => setTimeout(r, 40))
    expect(bodies.at(-1).selections).toEqual([])
  })

  it('a reset of one question drops only its own waiting answer', async () => {
    const { s, bodies } = session()
    const a = s.answer({ size: 'small', material: 'steel' }, { debounceMs: 20 })
    await Promise.all([s.reset('size'), a])
    expect(bodies.at(-1).selections).toHaveLength(1)
  })
})

describe('a reply whose body never ends', () => {
  it('times out like a request without a reply', async () => {
    const t = new Transport({ baseUrl: 'http://e.test', timeoutMs: 20, retry: { maxRetries: 0 }, fetch: (async (_u: any, i: any) => stalled(i)) as typeof fetch })
    await expect(t.get('/v1/catalogs')).rejects.toBeInstanceOf(NetworkError)
  }, 1000)

  it('is given up with AbortError when the caller aborts', async () => {
    const t = new Transport({ baseUrl: 'http://e.test', fetch: (async (_u: any, i: any) => stalled(i)) as typeof fetch })
    const ctl = new AbortController()
    const p = t.get('/v1/catalogs', { signal: ctl.signal })
    setTimeout(() => ctl.abort(), 10)
    await expect(p).rejects.toBeInstanceOf(AbortError)
  }, 1000)

  it('a quote request aborted while its reply is read is an AbortError too', async () => {
    const ctl = new AbortController()
    const p = requestQuote({} as any, { quoteApiUrl: 'http://q.test', apiKey: 'osn_pk_x', signal: ctl.signal, fetch: (async (_u: any, i: any) => stalled(i)) as typeof fetch })
    setTimeout(() => ctl.abort(), 10)
    await expect(p).rejects.toBeInstanceOf(AbortError)
  }, 1000)

  it('a 200 that is not JSON is a typed error', async () => {
    const t = new Transport({ baseUrl: 'http://e.test', fetch: (async () => new Response('<html>', { status: 200 })) as typeof fetch })
    await expect(t.get('/v1/catalogs')).rejects.toBeInstanceOf(ContractError)
  })
})

describe('a pinned version and a followed catalog', () => {
  const manager = () =>
    new CatalogManager(new Transport({ baseUrl: 'http://e.test', fetch: (async (u: any) => json(String(u).includes('/current/') ? { v: 1, catalog_id: ID, version: 'rv-1' } : sampleDoc)) as typeof fetch }), 'http://a.test')

  it('a version read first does not stop the catalog read by id from following its current version', async () => {
    const m = manager()
    await m.get('rv-1')
    expect((await m.get(ID)).id).toBe(ID)
  })

  it('a version read after its catalog stays pinned', async () => {
    const m = manager()
    await m.get(ID)
    expect((await m.get('rv-1')).id).not.toBe(ID)
  })
})

it('a refused basket input says what is wrong and names the field', () => {
  const basket = new Catalog(sampleDoc as any, 'rv-1', 'http://a.test', undefined, {} as Transport).basket({ region: 'EU', currency: 'EUR' })
  let e: unknown
  try { basket.add({}, 0) } catch (x) { e = x }
  expect(e).toBeInstanceOf(InvalidAnswerError)
  expect(e).toMatchObject({ field: 'quantity', message: 'The quantity must be a whole number from 1 to 1,000,000,000.' })
})
