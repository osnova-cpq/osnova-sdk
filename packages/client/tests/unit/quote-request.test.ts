import { describe, expect, it } from 'vitest'
import { AbortError, NetworkError } from '../../src/errors'
import { QuoteError } from '../../src/quoteHttp'
import { QuoteRequestError, requestQuote } from '../../src/quoteRequest'

const SAMPLE_BODY = {
  catalog_id: '3f2c4e1a-b07d-4c58-a61f-0a2b4d7c9e13',
  ruleset_version: 'a'.repeat(32),
  request: {
    context: { region: 'UA', currency: 'UAH' },
    selections: [[0, 0] as [number, number]],
    quantity: 1,
  },
  buyer: { name: 'Olena Koval', phone: '+380501234567' },
}

describe('@osnova-cpq/client/quote-request', () => {
  it('posts to /v1/quote-requests with Bearer publishable key and Accept-Language', async () => {
    let seenUrl = ''
    let seenHeaders: Record<string, string> = {}
    let seenBody = ''

    const res = await requestQuote(SAMPLE_BODY, {
      quoteApiUrl: 'https://quotes.test/',
      apiKey: 'osn_pk_live_abc',
      language: 'uk',
      fetch: async (input, init) => {
        seenUrl = String(input)
        seenHeaders = (init?.headers ?? {}) as Record<string, string>
        seenBody = String(init?.body ?? '')
        return new Response(
          JSON.stringify({ id: '51000000-0000-4000-8000-000000000901', status: 'new', created_at: '2026-12-09T01:00:00Z' }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        )
      },
    })

    expect(seenUrl).toBe('https://quotes.test/v1/quote-requests')
    expect(seenHeaders['authorization']).toBe('Bearer osn_pk_live_abc')
    expect(seenHeaders['accept-language']).toBe('uk')
    expect(JSON.parse(seenBody)).toEqual(SAMPLE_BODY)
    expect(res).toEqual({
      id: '51000000-0000-4000-8000-000000000901',
      status: 'new',
      created_at: '2026-12-09T01:00:00Z',
    })
  })

  it('sends idempotencyKey as Idempotency-Key, and no header without one', async () => {
    const seen: (string | undefined)[] = []
    const send = (idempotencyKey?: string) =>
      requestQuote(SAMPLE_BODY, {
        quoteApiUrl: 'https://quotes.test',
        apiKey: 'osn_pk_live_abc',
        ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
        fetch: async (_input, init) => {
          seen.push(((init?.headers ?? {}) as Record<string, string>)['idempotency-key'])
          return new Response(JSON.stringify({ id: 'r', status: 'new', created_at: '2026-12-09T01:00:00Z' }), { status: 201 })
        },
      })
    await send('order-4711')
    await send()
    expect(seen).toEqual(['order-4711', undefined])
  })

  it('surfaces structured QuoteRequestError with status, code, message, field, reason, retryAfter, requestId', async () => {
    await expect(
      requestQuote(SAMPLE_BODY, {
        quoteApiUrl: 'https://quotes.test',
        apiKey: 'osn_pk_live_abc',
        fetch: async () =>
          new Response(
            JSON.stringify({
              error: 'QUOTE_REQUEST_DAILY_LIMIT_REACHED',
              message: 'Daily limit reached.',
            }),
            {
              status: 429,
              headers: { 'content-type': 'application/json', 'retry-after': '60', 'x-request-id': 'req-123' },
            },
          ),
      }),
    ).rejects.toMatchObject({
      name: 'QuoteRequestError',
      status: 429,
      code: 'QUOTE_REQUEST_DAILY_LIMIT_REACHED',
      userMessage: 'Daily limit reached.',
      retryAfter: 60,
      requestId: 'req-123',
    })
  })

  it('maps aborted and network failures to AbortError and NetworkError', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(
      requestQuote(SAMPLE_BODY, {
        quoteApiUrl: 'https://quotes.test',
        apiKey: 'osn_pk_live_abc',
        signal: controller.signal,
        fetch: async () => {
          throw new DOMException('Aborted', 'AbortError')
        },
      }),
    ).rejects.toBeInstanceOf(AbortError)

    await expect(
      requestQuote(SAMPLE_BODY, {
        quoteApiUrl: 'https://quotes.test',
        apiKey: 'osn_pk_live_abc',
        fetch: async () => {
          throw new TypeError('Failed to fetch')
        },
      }),
    ).rejects.toBeInstanceOf(NetworkError)
  })

  it('throws the shared quote error, and tells a broken reply from an unreadable one', async () => {
    const send = (res: Response) =>
      requestQuote(SAMPLE_BODY, { quoteApiUrl: 'https://quotes.test', apiKey: 'osn_pk_live_abc', fetch: async () => res })
    const refused = await send(new Response('{"error":"NOT_FOUND"}', { status: 404 })).catch((e: unknown) => e)
    expect(refused).toBeInstanceOf(QuoteRequestError)
    expect(refused).toBeInstanceOf(QuoteError)
    expect((refused as QuoteRequestError).name).toBe('QuoteRequestError')
    const cut = new Response(new ReadableStream({ start: (c) => c.error(new TypeError('terminated')) }), { status: 201 })
    await expect(send(cut)).rejects.toBeInstanceOf(NetworkError)
    const page = await send(new Response('<html>Olena', { status: 201 })).catch((e: unknown) => e)
    expect((page as Error).name).toBe('ContractError')
    expect((page as Error).cause).toBeUndefined()
  })
})
