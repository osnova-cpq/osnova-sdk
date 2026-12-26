import { afterEach, describe, expect, it, vi } from 'vitest'
import { AbortError, HttpError, NetworkError } from '../../src/errors'
import { retryAfterMs, Transport } from '../../src/transport'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

describe('Transport layer (T010)', () => {
  it('performs basic GET and POST requests', async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/v1/catalogs')) {
        return new Response(JSON.stringify({ catalogs: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      if (url.endsWith('/v1/evaluate')) {
        return new Response(JSON.stringify({ status: 'valid', complete: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response('Not found', { status: 404 })
    })

    const transport = new Transport({ baseUrl: 'http://127.0.0.1:8787', fetch: mockFetch })
    const catalogs = await transport.get<{ catalogs: any[] }>('/v1/catalogs')
    expect(catalogs).toEqual({ catalogs: [] })

    const evalReply = await transport.post<{ status: string }>('/v1/evaluate', { v: 1 })
    expect(evalReply.status).toBe('valid')
  })

  it('supports ETag caching and 304 Not Modified', async () => {
    const mockFetch = vi.fn().mockResolvedValue(new Response(null, { status: 304 }))
    const transport = new Transport({ baseUrl: 'http://127.0.0.1:8787', fetch: mockFetch })

    const res = await transport.getCatalogWithEtag('/v1/catalog/v1', 'etag-123')
    expect(res.notModified).toBe(true)

    expect(mockFetch).toHaveBeenCalledWith(
      'http://127.0.0.1:8787/v1/catalog/v1',
      expect.objectContaining({
        headers: expect.objectContaining({ 'if-none-match': 'etag-123' }),
      }),
    )
  })

  it('retries on network error up to maxRetries with backoff', async () => {
    let attempts = 0
    const mockFetch = vi.fn().mockImplementation(async () => {
      attempts++
      if (attempts < 3) {
        throw new Error('ECONNRESET')
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })

    const transport = new Transport({
      baseUrl: 'http://127.0.0.1:8787',
      fetch: mockFetch,
      retry: { maxRetries: 3, baseDelayMs: 1, maxDelayMs: 5 },
    })

    const data = await transport.get<{ ok: boolean }>('/v1/catalogs')
    expect(data.ok).toBe(true)
    expect(attempts).toBe(3)
  })

  it('does NOT retry on 4xx client errors (other than 429)', async () => {
    let attempts = 0
    const mockFetch = vi.fn().mockImplementation(async () => {
      attempts++
      return new Response(
        JSON.stringify({ error: 'MALFORMED_REQUEST', message: 'Malformed JSON' }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      )
    })

    const transport = new Transport({
      baseUrl: 'http://127.0.0.1:8787',
      fetch: mockFetch,
      retry: { maxRetries: 3, baseDelayMs: 1, maxDelayMs: 5 },
    })

    await expect(transport.post('/v1/evaluate', {})).rejects.toThrow(HttpError)
    expect(attempts).toBe(1)
  })

  it('does NOT send x-osnova-client-request-id in standard browser requests to avoid CORS rejection', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )

    const transport = new Transport({ baseUrl: 'http://127.0.0.1:8787', fetch: mockFetch })
    await transport.get('/v1/catalogs')

    const call = mockFetch.mock.calls[0]
    expect(call).toBeDefined()
    const [, init] = call!
    const headers = init?.headers as Record<string, string>
    expect(headers?.['x-osnova-client-request-id']).toBeUndefined()
  })

  it('handles abort signal properly', async () => {
    const controller = new AbortController()
    controller.abort()

    const mockFetch = vi.fn().mockRejectedValue(new DOMException('The user aborted a request.', 'AbortError'))
    const transport = new Transport({ baseUrl: 'http://127.0.0.1:8787', fetch: mockFetch })

    await expect(transport.get('/v1/catalogs', { signal: controller.signal })).rejects.toThrow()
  })

  it('caps Retry-After delta-seconds at 30s by default (configurable) and uses default backoff for invalid or zero values', async () => {
    vi.useFakeTimers()
    try {
      const delays: number[] = []
      const origSetTimeout = globalThis.setTimeout
      const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
        if (typeof ms === 'number' && ms > 0) delays.push(ms)
        return origSetTimeout(fn, 0)
      }) as typeof setTimeout)

      // 1) Retry-After: 120 capped to 30_000 ms
      let calls = 0
      const fetch1 = vi.fn().mockImplementation(async () => {
        calls++
        if (calls === 1) {
          return new Response(JSON.stringify({ error: 'RATE_LIMITED' }), {
            status: 429,
            headers: { 'content-type': 'application/json', 'retry-after': '120' },
          })
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      })
      const t1 = new Transport({ baseUrl: 'http://127.0.0.1:8787', fetch: fetch1, timeoutMs: 0 })
      const p1 = t1.post('/v1/evaluate', { v: 1 })
      await vi.runAllTimersAsync()
      await p1
      expect(delays[0]).toBe(30000)

      // 2) Configurable maxRetryAfterMs + a past HTTP-date / zero never retries immediately
      delays.length = 0
      calls = 0
      const fetch2 = vi.fn().mockImplementation(async () => {
        calls++
        if (calls === 1) {
          return new Response(JSON.stringify({ error: 'RATE_LIMITED' }), {
            status: 429,
            headers: { 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' },
          })
        }
        if (calls === 2) {
          return new Response(JSON.stringify({ error: 'RATE_LIMITED' }), {
            status: 429,
            headers: { 'retry-after': '0' },
          })
        }
        if (calls === 3) {
          return new Response(JSON.stringify({ error: 'RATE_LIMITED' }), {
            status: 429,
            headers: { 'retry-after': '10' },
          })
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      })
      const t2 = new Transport({
        baseUrl: 'http://127.0.0.1:8787',
        fetch: fetch2,
        timeoutMs: 0, // only backoff timers are counted here
        retry: { maxRetries: 3, baseDelayMs: 50, maxDelayMs: 200, maxRetryAfterMs: 5000 },
      })
      const p2 = t2.post('/v1/evaluate', { v: 1 })
      await vi.runAllTimersAsync()
      await p2
      expect(delays).toHaveLength(3)
      expect(delays[0]).toBeGreaterThan(0)
      expect(delays[0]).toBeLessThanOrEqual(200)
      expect(delays[1]).toBeGreaterThan(0)
      expect(delays[1]).toBeLessThanOrEqual(200)
      expect(delays[2]).toBe(5000)

      spy.mockRestore()
    } finally {
      vi.useRealTimers()
    }
  })

  it('aborts a 429 Retry-After wait immediately when AbortSignal fires', async () => {
    const controller = new AbortController()
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'RATE_LIMITED' }), {
        status: 429,
        headers: { 'retry-after': '30' },
      }),
    )
    const transport = new Transport({ baseUrl: 'http://127.0.0.1:8787', fetch: fetchFn })
    const start = Date.now()
    setTimeout(() => controller.abort(), 15)
    await expect(transport.post('/v1/evaluate', { v: 1 }, { signal: controller.signal })).rejects.toThrow(AbortError)
    expect(Date.now() - start).toBeLessThan(1000)
  })

  it('treats a bodiless 429 as RATE_LIMITED with default wait and throws HttpError RATE_LIMITED when exhausted', async () => {
    const fetchFn = vi.fn().mockImplementation(async () => new Response(null, { status: 429 }))
    const transport = new Transport({
      baseUrl: 'http://127.0.0.1:8787',
      fetch: fetchFn,
      retry: { maxRetries: 1, baseDelayMs: 1, maxDelayMs: 5 },
    })
    await expect(transport.post('/v1/evaluate', { v: 1 })).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
    })
    expect(fetchFn).toHaveBeenCalledTimes(2)
  })
})

// A browser's fetch refuses any receiver but the window; Node's does not, so only a stub like this one sees it.
describe('Transport in a browser, which refuses a fetch called as a method', () => {
  const seen: { url: string; init: RequestInit | undefined }[] = []
  let fail = 0
  const browserFetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    if (this !== undefined && this !== globalThis) throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation")
    seen.push({ url: String(input), init })
    if (fail > 0) {
      fail--
      return Promise.reject(new TypeError('Failed to fetch'))
    }
    return Promise.resolve(
      new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }),
    )
  } as typeof fetch

  afterEach(() => {
    seen.length = 0
    fail = 0
    vi.unstubAllGlobals()
  })

  describe.each([
    ['no fetch option', {}],
    ['that function passed as fetch', { fetch: browserFetch }],
  ])('with %s', (_name, option) => {
    const make = () => {
      vi.stubGlobal('fetch', browserFetch)
      return new Transport({ baseUrl: 'http://api.test', retry: { maxRetries: 1, baseDelayMs: 1 }, ...option })
    }

    it('get', async () => {
      await expect(make().get('/v1/catalogs')).resolves.toEqual({ ok: true })
    })

    it('post', async () => {
      await expect(make().post('/v1/evaluate', { v: 1 })).resolves.toEqual({ ok: true })
    })

    it('getCatalogWithEtag', async () => {
      await expect(make().getCatalogWithEtag('/v1/catalog/x')).resolves.toMatchObject({ data: { ok: true } })
    })

    it('hands over the url, headers, body and abort signal unchanged, also on a retry', async () => {
      const { signal } = new AbortController()
      fail = 1
      await make().post('/v1/evaluate', { v: 1 }, { signal, headers: { 'x-extra': '1' } })
      expect(seen).toHaveLength(2)
      for (const { url, init } of seen) {
        expect(url).toBe('http://api.test/v1/evaluate')
        expect(init?.signal).toBeInstanceOf(AbortSignal) // the caller's signal composed with the attempt timeout
        expect(init?.body).toBe('{"v":1}')
        expect(init?.headers).toMatchObject({ 'x-extra': '1' })
      }
    })

    it('still reports an aborted request as AbortError', async () => {
      const abortingFetch = function (this: unknown) {
        if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation')
        return Promise.reject(new DOMException('The user aborted a request.', 'AbortError'))
      } as typeof fetch
      vi.stubGlobal('fetch', abortingFetch)
      const again = new Transport({ baseUrl: 'http://api.test', ...('fetch' in option ? { fetch: abortingFetch } : {}) })
      await expect(again.get('/v1/catalogs')).rejects.toThrow(AbortError)
    })
  })

  it('uses a global fetch patched after the transport was made', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('the old fetch')))
    const transport = new Transport({ baseUrl: 'http://api.test', retry: { maxRetries: 0 } })
    vi.stubGlobal('fetch', browserFetch)
    await expect(transport.get('/v1/catalogs')).resolves.toEqual({ ok: true })
  })
})

describe('Transport: transient statuses', () => {
  const fast = { maxRetries: 2, baseDelayMs: 1, maxDelayMs: 2 }

  it.each([408, 429, 500, 502, 503, 504])('retries %i on an idempotent call, then succeeds', async (status) => {
    let calls = 0
    const fetchFn = vi.fn().mockImplementation(async () => (++calls < 2 ? json({ error: 'X' }, status) : json({ ok: true })))
    const t = new Transport({ baseUrl: 'http://api.test', fetch: fetchFn, retry: fast })
    await expect(t.post('/v1/evaluate', { v: 1 })).resolves.toEqual({ ok: true })
    expect(calls).toBe(2)
  })

  it.each([400, 401, 404, 409, 422, 501])('does not retry %i', async (status) => {
    const fetchFn = vi.fn().mockImplementation(async () => json({ error: 'X' }, status))
    const t = new Transport({ baseUrl: 'http://api.test', fetch: fetchFn, retry: fast })
    await expect(t.get('/v1/catalogs')).rejects.toMatchObject({ status })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('gives up after maxRetries and reports the last status', async () => {
    const fetchFn = vi.fn().mockImplementation(async () => json({ error: 'BAD_GATEWAY' }, 502))
    const t = new Transport({ baseUrl: 'http://api.test', fetch: fetchFn, retry: fast })
    await expect(t.get('/v1/catalogs')).rejects.toMatchObject({ status: 502, code: 'BAD_GATEWAY' })
    expect(fetchFn).toHaveBeenCalledTimes(3)
  })

  it('honours Retry-After on a 503 and aborts the wait', async () => {
    const controller = new AbortController()
    const fetchFn = vi.fn().mockImplementation(async () => json({}, 503, { 'retry-after': '30' }))
    const t = new Transport({ baseUrl: 'http://api.test', fetch: fetchFn })
    setTimeout(() => controller.abort(), 10)
    await expect(t.get('/v1/catalogs', { signal: controller.signal })).rejects.toThrow(AbortError)
  })
})

describe('Transport: Retry-After (RFC 9110 §10.2.3)', () => {
  const parse = (value: string | null, max = 30000) =>
    retryAfterMs(value, max)

  afterEach(() => vi.useRealTimers())

  it('reads delay-seconds, capped at maxRetryAfterMs', () => {
    expect(parse('5')).toBe(5000)
    expect(parse(' 7 ')).toBe(7000)
    expect(parse('120')).toBe(30000)
    expect(parse('120', 5000)).toBe(5000)
  })

  it('ignores zero, negative, fractional and malformed values', () => {
    for (const v of [null, '', '0', '-5', '1.5', '1e3', 'soon', '10 seconds', '2026-12-20', '12/20/2026']) expect(parse(v), String(v)).toBeUndefined()
  })

  it('reads the three HTTP-date forms relative to now, capped', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('Sun, 06 Nov 1994 08:49:07 GMT'))
    expect(parse('Sun, 06 Nov 1994 08:49:37 GMT')).toBe(30000) // IMF-fixdate
    expect(parse('Sunday, 06-Nov-94 08:49:17 GMT')).toBe(10000) // rfc850
    expect(parse('Sun Nov  6 08:49:12 1994')).toBe(5000) // asctime, no zone: GMT whatever the local zone
    expect(parse('Sun, 06 Nov 1994 09:49:07 GMT')).toBe(30000) // an hour away is capped
    expect(parse('Sun, 06 Nov 1994 09:49:07 GMT', 3_600_000)).toBe(3_600_000)
  })

  it('treats a past or present HTTP-date as no wait information, so backoff applies', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('Sun, 06 Nov 1994 08:49:07 GMT'))
    expect(parse('Sun, 06 Nov 1994 08:49:07 GMT')).toBeUndefined()
    expect(parse('Sun, 06 Nov 1994 08:00:00 GMT')).toBeUndefined()
    expect(parse('Sun Nov  6 08:00:00 1994')).toBeUndefined()
    expect(parse('Sun, 99 Foo 1994 08:49:37 GMT')).toBeUndefined()
  })

  it('waits the HTTP-date delay before retrying', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('Sun, 06 Nov 1994 08:49:07 GMT'))
    let calls = 0
    const fetchFn = vi.fn().mockImplementation(async () =>
      ++calls === 1 ? json({}, 503, { 'retry-after': 'Sun, 06 Nov 1994 08:49:12 GMT' }) : json({ ok: true }),
    )
    const t = new Transport({ baseUrl: 'http://api.test', fetch: fetchFn, timeoutMs: 0 })
    const p = t.get('/v1/catalogs')
    await vi.advanceTimersByTimeAsync(4999)
    expect(calls).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    await expect(p).resolves.toEqual({ ok: true })
    expect(calls).toBe(2)
  })
})

describe('Transport: per-attempt timeout', () => {
  afterEach(() => vi.useRealTimers())

  // A fetch that never answers, but rejects like a real one when its signal aborts.
  const hanging = () =>
    vi.fn().mockImplementation(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_res, rej) => {
          init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')), { once: true })
        }),
    )

  it('defaults to 30 s, then reports a NetworkError naming the timeout', async () => {
    vi.useFakeTimers()
    const fetchFn = hanging()
    const t = new Transport({ baseUrl: 'http://api.test', fetch: fetchFn, retry: { maxRetries: 0 } })
    expect(t.timeoutMs).toBe(30000)
    const p = t.get('/v1/catalogs')
    const assertion = expect(p).rejects.toThrow(NetworkError)
    await vi.advanceTimersByTimeAsync(29999)
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    await assertion
    await expect(p).rejects.toMatchObject({ name: 'NetworkError', cause: expect.stringContaining('timeout 30000ms') })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('times out a fetch that ignores its signal', async () => {
    vi.useFakeTimers()
    const t = new Transport({ baseUrl: 'http://api.test', fetch: () => new Promise<Response>(() => {}), timeoutMs: 50, retry: { maxRetries: 0 } })
    const assertion = expect(t.get('/v1/catalogs')).rejects.toMatchObject({ name: 'NetworkError', cause: expect.stringContaining('timeout 50ms') })
    await vi.advanceTimersByTimeAsync(50)
    await assertion
  })

  it('aborts the request on the wire when the timeout fires', async () => {
    vi.useFakeTimers()
    let seen: AbortSignal | undefined
    const fetchFn = vi.fn().mockImplementation((_u: string, init?: RequestInit) => {
      seen = init?.signal ?? undefined
      return new Promise<Response>(() => {})
    })
    const t = new Transport({ baseUrl: 'http://api.test', fetch: fetchFn, timeoutMs: 20, retry: { maxRetries: 0 } })
    const assertion = expect(t.get('/v1/catalogs')).rejects.toThrow(NetworkError)
    await vi.advanceTimersByTimeAsync(20)
    await assertion
    expect(seen?.aborted).toBe(true)
  })

  it('retries a timed-out attempt on an idempotent call, each attempt with its own timer', async () => {
    vi.useFakeTimers()
    let calls = 0
    const fetchFn = vi.fn().mockImplementation((_u: string, init?: RequestInit) => {
      if (++calls < 3) return new Promise<Response>((_r, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('a', 'AbortError'))))
      return Promise.resolve(json({ ok: true }))
    })
    const t = new Transport({ baseUrl: 'http://api.test', fetch: fetchFn, timeoutMs: 100, retry: { maxRetries: 3, baseDelayMs: 1, maxDelayMs: 2 } })
    const p = t.post('/v1/evaluate', { v: 1 })
    await vi.advanceTimersByTimeAsync(1000)
    await expect(p).resolves.toEqual({ ok: true })
    expect(calls).toBe(3)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a request option overrides the transport value', async () => {
    vi.useFakeTimers()
    const t = new Transport({ baseUrl: 'http://api.test', fetch: hanging(), timeoutMs: 10_000, retry: { maxRetries: 0 } })
    const assertion = expect(t.get('/v1/catalogs', { timeoutMs: 5 })).rejects.toMatchObject({ name: 'NetworkError', cause: expect.stringContaining('timeout 5ms') })
    await vi.advanceTimersByTimeAsync(5)
    await assertion
  })

  it.each([0, Infinity])('timeoutMs %s sets no timer and never times out', async (timeoutMs) => {
    vi.useFakeTimers()
    const ok = new Transport({ baseUrl: 'http://api.test', fetch: vi.fn().mockResolvedValue(json({ ok: true })), timeoutMs })
    await expect(ok.get('/v1/catalogs')).resolves.toEqual({ ok: true })
    expect(vi.getTimerCount()).toBe(0)

    const controller = new AbortController()
    const t = new Transport({ baseUrl: 'http://api.test', fetch: hanging(), timeoutMs, retry: { maxRetries: 0 } })
    const assertion = expect(t.get('/v1/catalogs', { signal: controller.signal })).rejects.toThrow(AbortError)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(vi.getTimerCount()).toBe(0) // still pending after ten minutes
    controller.abort()
    await assertion
  })

  it('clears the timer after success, an HTTP error and a thrown fetch', async () => {
    vi.useFakeTimers()
    const cases: Array<[string, () => Promise<Response>]> = [
      ['success', async () => json({ ok: true })],
      ['http error', async () => json({ error: 'NOPE' }, 404)],
      ['throw', async () => Promise.reject(new Error('boom'))],
      ['sync throw', () => {
        throw new Error('boom')
      }],
    ]
    for (const [, fn] of cases) {
      const t = new Transport({ baseUrl: 'http://api.test', fetch: fn as typeof fetch, retry: { maxRetries: 0 } })
      await t.get('/v1/catalogs').catch(() => {})
      expect(vi.getTimerCount()).toBe(0)
    }
  })

  it('a caller abort mid-flight is an AbortError, clears the timer and does not retry', async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    const fetchFn = hanging()
    const t = new Transport({ baseUrl: 'http://api.test', fetch: fetchFn })
    const assertion = expect(t.get('/v1/catalogs', { signal: controller.signal })).rejects.toThrow(AbortError)
    await vi.advanceTimersByTimeAsync(10)
    controller.abort()
    await assertion
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('an already-aborted caller signal never reaches fetch', async () => {
    const controller = new AbortController()
    controller.abort()
    const fetchFn = vi.fn()
    const t = new Transport({ baseUrl: 'http://api.test', fetch: fetchFn })
    await expect(t.get('/v1/catalogs', { signal: controller.signal })).rejects.toThrow(AbortError)
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('composes the caller signal: aborting it aborts the signal fetch sees', async () => {
    const controller = new AbortController()
    let seen: AbortSignal | undefined
    const fetchFn = vi.fn().mockImplementation(async (_u: string, init?: RequestInit) => {
      seen = init?.signal ?? undefined
      controller.abort()
      expect(seen?.aborted).toBe(true)
      throw new DOMException('aborted', 'AbortError')
    })
    const t = new Transport({ baseUrl: 'http://api.test', fetch: fetchFn })
    await expect(t.post('/v1/evaluate', { v: 1 }, { signal: controller.signal })).rejects.toThrow(AbortError)
    expect(seen).not.toBe(controller.signal)
  })

  it('passes a signal to fetch even without a caller signal, and none is aborted on success', async () => {
    let seen: AbortSignal | undefined
    const fetchFn = vi.fn().mockImplementation(async (_u: string, init?: RequestInit) => {
      seen = init?.signal ?? undefined
      return json({ ok: true })
    })
    await new Transport({ baseUrl: 'http://api.test', fetch: fetchFn }).get('/v1/catalogs')
    expect(seen).toBeInstanceOf(AbortSignal)
    expect(seen?.aborted).toBe(false)
  })

  it('getCatalogWithEtag uses the transport timeout', async () => {
    vi.useFakeTimers()
    const t = new Transport({ baseUrl: 'http://api.test', fetch: hanging(), timeoutMs: 7, retry: { maxRetries: 0 } })
    const assertion = expect(t.getCatalogWithEtag('/v1/catalog/v1')).rejects.toMatchObject({ name: 'NetworkError', cause: expect.stringContaining('timeout 7ms') })
    await vi.advanceTimersByTimeAsync(7)
    await assertion
  })
})

describe('the reply\'s x-request-id on HttpError', () => {
  const failing = (headers: Record<string, string>) =>
    new Transport({ baseUrl: 'http://127.0.0.1:8787', retry: { maxRetries: 0 }, fetch: vi.fn().mockImplementation(async () => json({ error: 'INTERNAL' }, 500, headers)) })

  it('keeps it, from a POST, a GET and a catalog read', async () => {
    const t = failing({ 'x-request-id': '0f8b7c1e-1111-4222-8333-444455556666' })
    for (const call of [() => t.post('/v1/evaluate', { v: 1 }), () => t.get('/v1/catalogs'), () => t.getCatalogWithEtag('/v1/catalog/x')]) {
      const err = await call().then(() => null, (e: unknown) => e)
      expect(err).toBeInstanceOf(HttpError)
      expect((err as HttpError).requestId).toBe('0f8b7c1e-1111-4222-8333-444455556666')
    }
  })

  it('is absent when the reply has none', async () => {
    const err = await failing({}).get('/v1/catalogs').then(() => null, (e: unknown) => e)
    expect((err as HttpError).requestId).toBeUndefined()
  })
})

describe('AbortSignal.any fallback', () => {
  it('combines caller signal and timeout when AbortSignal.any is unavailable', async () => {
    vi.useFakeTimers()
    const hangingFetch = () =>
      vi.fn().mockImplementation((_u: string, init?: RequestInit) =>
        new Promise<Response>((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))),
      )
    const orig = AbortSignal.any
    Object.defineProperty(AbortSignal, 'any', { value: undefined, configurable: true, writable: true })
    try {
      const controller = new AbortController()
      const t = new Transport({ baseUrl: 'http://api.test', fetch: hangingFetch(), timeoutMs: 5000, retry: { maxRetries: 0 } })
      const p = expect(t.get('/v1/catalogs', { signal: controller.signal })).rejects.toThrow(AbortError)
      await vi.advanceTimersByTimeAsync(10)
      controller.abort()
      await p

      const t2 = new Transport({ baseUrl: 'http://api.test', fetch: hangingFetch(), timeoutMs: 25, retry: { maxRetries: 0 } })
      const p2 = expect(t2.get('/v1/catalogs', { signal: new AbortController().signal })).rejects.toThrow(NetworkError)
      await vi.advanceTimersByTimeAsync(25)
      await p2
    } finally {
      Object.defineProperty(AbortSignal, 'any', { value: orig, configurable: true, writable: true })
    }
  })
})
