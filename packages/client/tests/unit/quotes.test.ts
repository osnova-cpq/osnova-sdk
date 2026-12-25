import { inspect } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AbortError,
  ContractError,
  HttpError,
  NetworkError,
  OsnovaError,
  QuoteError,
  createQuotesClient,
  type QuoteIssueRequest,
  type QuotesClientOptions,
} from '../../src/quotes'
import { QuoteRequestError } from '../../src/quoteRequest'

const SK = `osn_sk_live_${'0'.repeat(38)}`
const BODY = {
  catalog_id: '3f2c4e1a-b07d-4c58-a61f-0a2b4d7c9e13',
  ruleset_version: 'a'.repeat(32),
  request: { context: { region: 'UA', currency: 'UAH' }, selections: [[0, 1]] },
  customer: { name: 'Secret Customer Ltd' },
  // a member this version of the types does not name is passed through untouched
  language: 'uk',
} as unknown as QuoteIssueRequest
const ID = '8d1f5c2e-3b7a-4e60-9c1d-2a4b6c8d0e1f'

interface Seen {
  url: string
  method: string
  headers: Record<string, string>
  body?: string | undefined
}

/** A client over a fake service: each call is recorded and answered by the next reply. */
function client(replies: (Response | (() => Response))[], options: Partial<QuotesClientOptions> = {}) {
  const seen: Seen[] = []
  const quotes = createQuotesClient({
    quoteApiUrl: 'https://quotes.test/',
    secretKey: SK,
    fetch: async (input, init) => {
      seen.push({
        url: String(input),
        method: String(init?.method),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: init?.body as string | undefined,
      })
      const next = replies.shift()
      if (!next) throw new Error('no more replies')
      return typeof next === 'function' ? next() : next
    },
    ...options,
  })
  return { quotes, seen }
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

const failure = async (p: Promise<unknown>): Promise<QuoteError> => {
  try {
    await p
  } catch (e) {
    return e as QuoteError
  }
  throw new Error('expected a failure')
}

afterEach(() => vi.unstubAllGlobals())

describe('@osnova-cpq/client/quotes: issuing', () => {
  const reply = { id: ID, number: 'Q-2026-00042', total: 100, pdf_url: `/v1/quotes/${ID}/pdf` }

  it('sends the body as given with the key and tells a replay from a new quote', async () => {
    const { quotes, seen } = client([json(reply, 201), json(reply, 201, { 'idempotent-replayed': 'true' })], { language: 'uk' })
    const first = await quotes.issue(BODY, { idempotencyKey: 'order-1' })
    const again = await quotes.issue(BODY, { idempotencyKey: 'order-1' })
    expect(first).toEqual({ quote: reply, replayed: false })
    expect(again).toEqual({ quote: reply, replayed: true })
    expect(seen[0]).toEqual({
      url: 'https://quotes.test/v1/quotes',
      method: 'POST',
      headers: {
        authorization: `Bearer ${SK}`,
        'accept-language': 'uk',
        'content-type': 'application/json',
        'idempotency-key': 'order-1',
      },
      body: JSON.stringify(BODY),
    })
    expect(seen[1]!.body).toBe(seen[0]!.body)
  })

  it('sends nothing without a usable key', async () => {
    const { quotes, seen } = client([])
    for (const idempotencyKey of [undefined, '', 'two words', 'a'.repeat(256), 'line\nbreak']) {
      const err = await failure(quotes.issue(BODY, { idempotencyKey: idempotencyKey as string }))
      expect(err.code).toBe('MALFORMED_REQUEST')
      expect(err.field).toBe('Idempotency-Key')
    }
    expect(seen).toEqual([])
  })

  it('gives a refusal every member the service sent, and keeps the key and the body out of it', async () => {
    const { quotes, seen } = client([
      json(
        { error: 'CONFIGURATION_NOT_QUOTABLE', reason: 'INCOMPLETE_CONFIGURATION', position: 1, field: 'positions[1]', message: 'No.' },
        422,
        { 'x-request-id': 'req-9' },
      ),
    ])
    const err = await failure(quotes.issue(BODY, { idempotencyKey: 'k' }))
    expect(err).toBeInstanceOf(QuoteError)
    expect(err).toBeInstanceOf(HttpError)
    expect(err).toBeInstanceOf(OsnovaError)
    expect(err).not.toBeInstanceOf(QuoteRequestError)
    expect([err.name, err.status, err.code, err.field, err.reason, err.position, err.requestId, err.userMessage]).toEqual([
      'QuoteError', 422, 'CONFIGURATION_NOT_QUOTABLE', 'positions[1]', 'INCOMPLETE_CONFIGURATION', 1, 'req-9', 'No.',
    ])
    expect(err.docs).toContain('CONFIGURATION_NOT_QUOTABLE')
    const printed = inspect(err, { depth: 5 }) + JSON.stringify(err)
    expect(printed).not.toContain(SK)
    expect(printed).not.toContain('Secret Customer')
    expect(seen).toHaveLength(1)
  })

  it('never repeats a request: retryAfter and violations are the caller\'s to act on', async () => {
    const violations = [{ rule: 'LINE_DISCOUNT_ABOVE_LIMIT', limit: 1000, actual: 1500, role: 'approver', line: 0 }]
    for (const [status, code] of [[429, 'RATE_LIMITED'], [503, 'SERVICE_UNAVAILABLE'], [409, 'ISSUE_CONFLICT'], [500, 'INTERNAL']] as const) {
      const { quotes, seen } = client([json({ error: code, violations }, status, { 'retry-after': '7' })])
      const err = await failure(quotes.issue(BODY, { idempotencyKey: 'k' }))
      expect([err.status, err.code, err.retryAfter, err.violations]).toEqual([status, code, 7, violations])
      expect(seen).toHaveLength(1)
    }
  })

  it('reports a refusal that is no JSON, a lost network and a broken or unreadable reply', async () => {
    const proxy = await failure(client([new Response('<html>', { status: 502 })]).quotes.issue(BODY, { idempotencyKey: 'k' }))
    expect([proxy.status, proxy.code]).toEqual([502, 'HTTP_ERROR'])

    const offline = client([], { fetch: async () => Promise.reject(new TypeError('fetch failed')) }).quotes
    expect(await failure(offline.issue(BODY, { idempotencyKey: 'k' }))).toBeInstanceOf(NetworkError)

    const cut = new Response(new ReadableStream({ start: (c) => c.error(new TypeError('terminated')) }), { status: 201 })
    expect(await failure(client([cut]).quotes.issue(BODY, { idempotencyKey: 'k' }))).toBeInstanceOf(NetworkError)

    const page = await failure(client([new Response('<html>Secret Customer', { status: 201 })]).quotes.issue(BODY, { idempotencyKey: 'k' }))
    expect(page).toBeInstanceOf(ContractError)
    expect(inspect(page, { depth: 5 })).not.toContain('<html>')

    const empty = await failure(client([json({}, 201)]).quotes.issue(BODY, { idempotencyKey: 'k' }))
    expect(empty).toBeInstanceOf(ContractError)
  })

  it('stops waiting when the caller aborts', async () => {
    const ctl = new AbortController()
    const quotes = createQuotesClient({
      quoteApiUrl: 'https://quotes.test',
      secretKey: SK,
      fetch: (_input, init) =>
        new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')))),
    })
    const pending = quotes.issue(BODY, { idempotencyKey: 'k', signal: ctl.signal })
    ctl.abort()
    await expect(pending).rejects.toBeInstanceOf(AbortError)
  })
})

describe('@osnova-cpq/client/quotes: reading', () => {
  it('reads one quote by id or number', async () => {
    const { quotes, seen } = client([json({ number: 'Q-2026-00042' }), json({ number: 'TEST-2026-00001' })])
    await quotes.get('Q-2026-00042')
    await quotes.get(ID)
    expect(seen.map((s) => [s.method, s.url, s.headers['content-type'], s.body])).toEqual([
      ['GET', 'https://quotes.test/v1/quotes/Q-2026-00042', undefined, undefined],
      ['GET', `https://quotes.test/v1/quotes/${ID}`, undefined, undefined],
    ])
  })

  it('refuses an id that would name another route, before any request', async () => {
    const { quotes, seen } = client([])
    for (const bad of ['', '..', 'a/b', 'a.b', 'x?y', '%2e', 'follow-up', 'funnel', undefined as unknown as string]) {
      for (const call of [quotes.get(bad), quotes.pdf(bad), quotes.createLink(bad), quotes.revokeLink(bad), quotes.getRequest(bad), quotes.dismissRequest(bad), quotes.getApproval(bad)]) {
        expect((await failure(call)).code).toBe('MALFORMED_REQUEST')
      }
    }
    expect(seen).toEqual([])
  })

  it('follows next_cursor to the last page, keeping the filter', async () => {
    const { quotes, seen } = client([
      json({ quotes: [{ number: 'a' }, { number: 'b' }], next_cursor: '2026-12-01,2', truncated: true }),
      json({ quotes: [{ number: 'c' }], next_cursor: null, truncated: false }),
    ])
    const numbers: string[] = []
    for await (const q of quotes.list({ from: '2026-01-01', status: 'accepted', q: 'A & B', environment: 'test', limit: 2 })) numbers.push(q.number)
    expect(numbers).toEqual(['a', 'b', 'c'])
    const first = new URL(seen[0]!.url)
    const second = new URL(seen[1]!.url)
    expect(Object.fromEntries(first.searchParams)).toEqual({ from: '2026-01-01', status: 'accepted', q: 'A & B', environment: 'test', limit: '2' })
    expect(Object.fromEntries(second.searchParams)).toEqual({ ...Object.fromEntries(first.searchParams), cursor: '2026-12-01,2' })
    expect(seen).toHaveLength(2)
  })

  it('reads a quote by its number in the organization a person names', async () => {
    const { quotes, seen } = client([json({ number: 'Q-2026-00042' })])
    expect((await quotes.get('Q-2026-00042', { organizationId: ID })).number).toBe('Q-2026-00042')
    expect(seen[0]!.url).toBe(`https://quotes.test/v1/quotes/Q-2026-00042?organization_id=${ID}`)
  })

  it('asks for no further page when the caller stops, and reads one page on request', async () => {
    const page = { quotes: [{ number: 'a' }, { number: 'b' }], next_cursor: 'n', truncated: true }
    const { quotes, seen } = client([json(page), json(page)])
    for await (const q of quotes.list()) {
      expect(q.number).toBe('a')
      break
    }
    expect(await quotes.listPage({ organizationId: ID })).toEqual(page)
    expect(seen.map((s) => s.url)).toEqual(['https://quotes.test/v1/quotes', `https://quotes.test/v1/quotes?organization_id=${ID}`])
  })

  it('gives the PDF as bytes and its refusal as an error', async () => {
    const { quotes, seen } = client([
      new Response(new Uint8Array([37, 80, 68, 70]), { headers: { 'content-type': 'application/pdf' } }),
      json({ error: 'QUOTE_ERASED', message: 'Erased.' }, 410),
      new Response(new ReadableStream({ start: (c) => c.error(new TypeError('terminated')) })),
    ])
    expect([...(await quotes.pdf(ID))]).toEqual([37, 80, 68, 70])
    expect(seen[0]!.url).toBe(`https://quotes.test/v1/quotes/${ID}/pdf`)
    expect((await failure(quotes.pdf(ID))).code).toBe('QUOTE_ERASED')
    expect(await failure(quotes.pdf(ID))).toBeInstanceOf(NetworkError)
  })
})

describe('@osnova-cpq/client/quotes: links, buyer requests, approvals', () => {
  it('creates and revokes a buyer link', async () => {
    const link = { id: ID, quote_id: ID, url: '/v1/shared/t/pdf', page_url: '/v1/shared/t' }
    const { quotes, seen } = client([json(link, 201), json(link, 201), json({ id: ID, quote_id: ID, revoked_at: 'x' })])
    expect((await quotes.createLink(ID)).page_url).toBe('/v1/shared/t')
    await quotes.createLink(ID, { expires_in_days: 14 })
    await quotes.revokeLink(ID)
    expect(seen.map((s) => [s.method, s.url, s.body])).toEqual([
      ['POST', `https://quotes.test/v1/quotes/${ID}/links`, '{}'],
      ['POST', `https://quotes.test/v1/quotes/${ID}/links`, '{"expires_in_days":14}'],
      ['POST', `https://quotes.test/v1/quote-links/${ID}/revoke`, undefined],
    ])
  })

  it('lists, reads and dismisses buyer requests', async () => {
    const { quotes, seen } = client([
      json({ new_count: 1, items: [{ id: 'r1' }], next_cursor: 'c2' }),
      json({ new_count: 1, items: [{ id: 'r2' }] }),
      json({ id: ID, status: 'new' }),
      json({ request_id: ID, status: 'dismissed' }),
      json({ request_id: ID, status: 'dismissed' }),
    ])
    const ids: string[] = []
    for await (const r of quotes.listRequests({ status: 'new', organizationId: ID })) ids.push(r.id)
    expect(ids).toEqual(['r1', 'r2'])
    await quotes.getRequest(ID)
    await quotes.dismissRequest(ID)
    await quotes.dismissRequest(ID, 'spam')
    expect(seen.map((s) => [s.method, s.url.replace('https://quotes.test/v1/', ''), s.body])).toEqual([
      ['GET', `quote-requests?status=new&organization_id=${ID}`, undefined],
      ['GET', `quote-requests?status=new&cursor=c2&organization_id=${ID}`, undefined],
      ['GET', `quote-requests/${ID}`, undefined],
      ['POST', `quote-requests/${ID}/dismiss`, '{}'],
      ['POST', `quote-requests/${ID}/dismiss`, '{"reason":"spam"}'],
    ])
  })

  it('asks for an approval and reads its state', async () => {
    const { quotes, seen } = client([json({ id: ID, state: 'pending' }, 201), json({ id: ID, state: 'approved' })])
    const asked = await quotes.requestApproval({ ...BODY, reason: 'Fleet order' } as never)
    expect(asked.state).toBe('pending')
    expect((await quotes.getApproval(ID)).state).toBe('approved')
    expect(seen.map((s) => [s.method, s.url.replace('https://quotes.test/v1/', '')])).toEqual([
      ['POST', 'approvals'],
      ['GET', `approvals/${ID}`],
    ])
    expect(JSON.parse(seen[0]!.body!).reason).toBe('Fleet order')
  })
})

describe('@osnova-cpq/client/quotes: credentials', () => {
  const none = vi.fn(async () => json({}))
  const make = (options: Partial<QuotesClientOptions>) => () =>
    createQuotesClient({ quoteApiUrl: 'https://quotes.test', fetch: none, ...options })
  const refusal = (options: Partial<QuotesClientOptions>): OsnovaError => {
    try {
      make(options)()
    } catch (e) {
      return e as OsnovaError
    }
    throw new Error('expected a refusal')
  }
  const PK = `osn_pk_live_${'0'.repeat(38)}`

  it('refuses a publishable key, a key as a token, both credentials and neither, with no request and no key in the error', () => {
    const cases: Partial<QuotesClientOptions>[] = [
      { secretKey: PK },
      { accessToken: PK },
      { accessToken: SK },
      { secretKey: 'eyJhbGciOi.person.token' },
      { secretKey: `${SK}\n` },
      { accessToken: 'two words' },
      { secretKey: SK, accessToken: 'eyJ.a.b' },
      { secretKey: '' },
      {},
    ]
    for (const options of cases) {
      const err = refusal(options)
      expect(err).toBeInstanceOf(OsnovaError)
      expect(['KEY_KIND_NOT_ALLOWED', 'UNAUTHENTICATED']).toContain(err.code)
      expect(inspect(err)).not.toContain('osn_sk_live_0')
      expect(inspect(err)).not.toContain('osn_pk_live_0')
    }
    expect(none).not.toHaveBeenCalled()
  })

  it('refuses a secret key where there is a DOM, and takes a person\'s token there', () => {
    vi.stubGlobal('document', {})
    expect(refusal({ secretKey: SK }).code).toBe('KEY_KIND_NOT_ALLOWED')
    expect(make({ accessToken: 'eyJhbGciOi.person.token' })).not.toThrow()
    expect(none).not.toHaveBeenCalled()
  })

  it('shows no credential when the client is printed', () => {
    const quotes = make({ secretKey: SK })()
    expect(inspect(quotes, { depth: 5, showHidden: true }) + JSON.stringify(quotes)).not.toContain(SK)
  })
})
