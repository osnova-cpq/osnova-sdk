// HTTP transport layer: fetch pipeline, conditional caching, exponential backoff with jitter (FR-001, FR-008).
import type { CatalogDocument } from '@osnova-cpq/api-types'
import { AbortError, HttpError, NetworkError, RequestTooLargeError } from './errors'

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

/** One attempt, bounded by `timeoutMs`; the caller's signal aborts it too. The timer is cleared on every exit. */
function attempt(operation: (signal: AbortSignal) => Promise<Response>, signal: AbortSignal | undefined, timeoutMs: number): Promise<Response> {
  const ctl = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  // Started before the timer, so a fetch that throws at once leaves no timer behind.
  const pending = operation(signal ? AbortSignal.any([signal, ctl.signal]) : ctl.signal)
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
  return Promise.race([pending, timedOut]).finally(() => clearTimeout(timer))
}

/** Every call the SDK makes is idempotent (evaluate is stateless), so every call is retried. */
async function retrying(
  t: Transport,
  operation: (signal: AbortSignal) => Promise<Response>,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<Response> {
  for (let n = 0; ; ) {
    if (signal?.aborted) throw new AbortError()
    let res: Response | undefined
    let failure: unknown
    try {
      res = await attempt(operation, signal, timeoutMs)
      if (res.ok || res.status === 304) return res
    } catch (err: unknown) {
      if (err instanceof AbortError || (err instanceof Error && err.name === 'AbortError')) throw new AbortError()
      failure = err
    }
    // Network failures, timeouts and transient statuses (408, 429, 500, 502, 503, 504) are retried; 409 and other 4xx never are.
    if (!(n < t.maxRetries && (!res || /^(408|429|50[0234])$/.test(`${res.status}`)))) {
      if (res) return res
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
async function json<T>(res: Response): Promise<T> {
  if (res.ok) return (await res.json()) as T
  let body: any
  try {
    body = await res.json()
  } catch {
    body = { error: res.status === 429 ? 'RATE_LIMITED' : 'INTERNAL' }
  }
  throw new HttpError(res.status, body?.error ?? body?.code ?? 'INTERNAL', body?.message, body?.field)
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
  ): Promise<Response> {
    const init = { method, body: body ?? null, headers: { accept: 'application/json', ...auth(this.apiKey, path), ...headers } }
    const url = `${this.baseUrl}${path.startsWith('/') ? '' : '/'}${path}`
    return retrying(this, (s) => this.fetchFn(url, { ...init, signal: s }), signal, timeoutMs)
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
    const res = await this.send(path, 'GET', etag ? { 'if-none-match': etag } : undefined, undefined, signal)
    if (res.status === 304) return { notModified: true }
    return { notModified: false, data: await json<CatalogDocument>(res), etag: res.headers.get('etag') }
  }
}
