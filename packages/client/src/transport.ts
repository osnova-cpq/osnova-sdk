// HTTP transport layer: fetch pipeline, conditional caching, exponential backoff with jitter (FR-001, FR-008).
import type { CatalogDocument } from '@osnova-cpq/api-types'
import { AbortError, ContractError, HttpError, NetworkError, RequestTooLargeError } from './errors'

export interface RetryConfig {
  maxRetries?: number
  baseDelayMs?: number
  maxDelayMs?: number
  maxRetryAfterMs?: number
}

export interface TransportConfig {
  baseUrl: string
  apiKey?: string
  fetch?: typeof fetch
  retry?: RetryConfig
  /** Per-attempt timeout in ms (default 30,000); 0 or Infinity disables it. */
  timeoutMs?: number
}

export interface RequestOptions {
  signal?: AbortSignal
  /** Per-attempt timeout in ms for this call; overrides the transport's. 0 or Infinity disables it. */
  timeoutMs?: number
  headers?: Record<string, string>
  /** Largest body to send, in bytes (default 16,384; `/v1/orders/evaluate` takes up to 262,144). */
  maxBytes?: number
}

// Module functions rather than private methods: the minifier shortens their names (rule 108, the core bundle budget).

const auth = (apiKey: string | undefined, path: string): Record<string, string> =>
  apiKey && /^\/v1\/(evaluate|orders\/|catalog\/)/.test(path) ? { authorization: `Bearer ${apiKey}` } : {}

const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new AbortError())
    const onAbort = () => {
      clearTimeout(timer)
      reject(new AbortError())
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })

/** RFC 9110 §10.2.3: delay-seconds or HTTP-date, at most `max` ms. A past date, zero or malformed value gives undefined (jittered backoff). */
export function retryAfterMs(header: string | null | undefined, max: number): number | undefined {
  const v = header?.trim() ?? ''
  // Date.parse reads a zone-less asctime date (RFC 9110's third form, always GMT) as local time, hence the suffix.
  const ms = /^\d+$/.test(v) ? Number(v) * 1000 : /^[a-z]/i.test(v) ? Date.parse(v.replace(/( GMT)?$/, ' GMT')) - Date.now() : 0
  return ms > 0 ? Math.min(max, ms) : undefined
}

/** A reply with its JSON body (undefined when there is none), read inside the attempt: a body that stalls times out too. */
type Reply = [res: Response, body?: any]

/** Safari < 17.4 and older WebViews lack AbortSignal.any. */
function anySignal(a: AbortSignal, b: AbortSignal): { signal: AbortSignal; done: () => void } {
  if (typeof AbortSignal.any === 'function') return { signal: AbortSignal.any([a, b]), done: () => {} }
  const c = new AbortController()
  const on = () => c.abort(a.aborted ? a.reason : b.reason)
  if (a.aborted || b.aborted) { on(); return { signal: c.signal, done: () => {} } }
  a.addEventListener('abort', on, { once: true })
  b.addEventListener('abort', on, { once: true })
  return { signal: c.signal, done: () => { a.removeEventListener('abort', on); b.removeEventListener('abort', on) } }
}

/** One attempt, bounded by `timeoutMs`; the caller's signal aborts it too. The timer is cleared on every exit. */
function attempt(operation: (signal: AbortSignal) => Promise<Reply>, signal: AbortSignal | undefined, timeoutMs: number): Promise<Reply> {
  const ctl = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const link = signal ? anySignal(signal, ctl.signal) : null
  // Started before the timer, so a fetch that throws at once leaves no timer behind.
  const pending = operation(link ? link.signal : ctl.signal)
  // Raced, so a fetch that ignores its signal still times out; the race also handles that fetch's late rejection.
  const timedOut = new Promise<never>((_, reject) => {
    // 0, Infinity and anything past setTimeout's range: no timeout
    if (timeoutMs > 0 && timeoutMs < 2 ** 31) {
      timer = setTimeout(() => {
        reject(new Error(`timeout ${timeoutMs}ms`)) // first, so it beats the abort's own rejection
        ctl.abort()
      }, timeoutMs)
    }
  })
  return Promise.race([pending, timedOut]).finally(() => { clearTimeout(timer); link?.done() })
}

/** Every call the SDK makes is idempotent (evaluate is stateless), so every call is retried. */
async function retrying(
  t: Transport,
  operation: (signal: AbortSignal) => Promise<Reply>,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<Reply> {
  for (let n = 0; ; ) {
    if (signal?.aborted) throw new AbortError()
    let reply: Reply | undefined
    let failure: unknown
    try {
      reply = await attempt(operation, signal, timeoutMs)
      if (reply[0].ok || reply[0].status === 304) return reply
    } catch (err: unknown) {
      if (err instanceof AbortError || (err instanceof Error && err.name === 'AbortError')) throw new AbortError()
      failure = err
    }
    const res = reply?.[0]
    // Network failures, timeouts and transient statuses (408, 429, 500, 502, 503, 504) are retried; 409 and other 4xx never are.
    if (!(n < t.maxRetries && (!res || /^(408|429|50[0234])$/.test(`${res.status}`)))) {
      if (reply) return reply
      throw new NetworkError((failure as Error)?.message ?? String(failure))
    }
    n++
    // full jitter: uniform random in [1, exp] so a retry is never immediate
    await sleep(
      retryAfterMs(res?.headers.get('retry-after'), t.maxRetryAfterMs) ??
        1 + Math.floor(Math.random() * Math.min(t.maxDelayMs, t.baseDelayMs * 2 ** n)),
      signal,
    )
  }
}

/** The body of a 2xx reply, or the HttpError of any other. */
function json<T>([res, body]: Reply): T {
  if (res.ok) {
    if (body === undefined) throw new ContractError('The reply is not JSON.')
    return body as T
  }
  body ??= { error: res.status === 429 ? 'RATE_LIMITED' : 'INTERNAL' }
  throw new HttpError(res.status, body.error ?? body.code ?? 'INTERNAL', body.message, body.field, res.headers.get('x-request-id') ?? undefined)
}

export class Transport {
  readonly baseUrl: string
  private readonly apiKey?: string
  readonly fetchFn: typeof fetch
  readonly maxRetries: number
  readonly baseDelayMs: number
  readonly maxDelayMs: number
  readonly maxRetryAfterMs: number
  readonly timeoutMs: number

  constructor(config: TransportConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '')
    if (config.apiKey) this.apiKey = config.apiKey
    // No receiver: a browser throws "Illegal invocation" on `this.fetch(...)`. The global is looked up per call.
    const custom = config.fetch
    this.fetchFn = (input, init) => (custom ?? fetch)(input, init)
    const r = config.retry
    this.maxRetries = r?.maxRetries ?? 3
    this.baseDelayMs = r?.baseDelayMs ?? 100
    this.maxDelayMs = r?.maxDelayMs ?? 2000
    this.maxRetryAfterMs = r?.maxRetryAfterMs ?? 30000
    this.timeoutMs = config.timeoutMs ?? 30000
  }

  private send(
    path: string,
    method: string,
    headers?: Record<string, string>,
    body?: string,
    signal?: AbortSignal,
    timeoutMs = this.timeoutMs,
  ): Promise<Reply> {
    const init = { method, body: body ?? null, headers: { accept: 'application/json', ...auth(this.apiKey, path), ...headers } }
    const url = `${this.baseUrl}${path.startsWith('/') ? '' : '/'}${path}`
    return retrying(this, async (s) => {
      const res = await this.fetchFn(url, { ...init, signal: s })
      if (res.status === 304) return [res]
      try {
        return [res, await res.json()]
      } catch (e: any) {
        if (e?.name !== 'SyntaxError') throw e
        return [res]
      }
    }, signal, timeoutMs)
  }

  async get<T>(path: string, options?: RequestOptions): Promise<T> {
    return json<T>(await this.send(path, 'GET', options?.headers, undefined, options?.signal, options?.timeoutMs))
  }

  async post<T>(path: string, body: unknown, options?: RequestOptions): Promise<T> {
    const payload = JSON.stringify(body)
    const bytes = new TextEncoder().encode(payload).length
    const limit = options?.maxBytes ?? 16384
    if (bytes > limit) throw new RequestTooLargeError(bytes, limit)
    const headers = { 'content-type': 'application/json', ...options?.headers }
    return json<T>(await this.send(path, 'POST', headers, payload, options?.signal, options?.timeoutMs))
  }

  async getCatalogWithEtag(
    path: string,
    etag?: string,
    signal?: AbortSignal,
  ): Promise<{ notModified: boolean; data?: CatalogDocument; etag?: string | null }> {
    const reply = await this.send(path, 'GET', etag ? { 'if-none-match': etag } : undefined, undefined, signal)
    const [res] = reply
    if (res.status === 304) return { notModified: true }
    return { notModified: false, data: json<CatalogDocument>(reply), etag: res.headers.get('etag') }
  }
}
