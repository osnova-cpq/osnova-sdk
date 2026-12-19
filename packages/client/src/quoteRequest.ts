// Thin transport helper for anonymous buyer quote requests (POST /v1/quote-requests).
// Transport only: zero pricing, validation, or completeness logic lives here (rule 2, rule 107).
import type { QuoteRequestCreateReply, QuoteRequestCreateRequest } from '@osnova-cpq/api-types'
import { AbortError, ContractError, HttpError, NetworkError } from './errors'

export type { QuoteRequestCreateReply, QuoteRequestCreateRequest }

export interface QuoteRequestPositionPayload {
  catalog_id?: string
  ruleset_version?: string
  selections: [number, number][]
  quantity?: number
  finished?: number[]
  numbers?: [number, number][]
  texts?: [number, string][]
  label?: string
}

export interface QuoteRequestPayload {
  catalog_id: string
  ruleset_version?: string
  request: {
    context: { region: string; currency: string }
    selections?: [number, number][]
    quantity?: number
    finished?: number[]
    numbers?: [number, number][]
    today?: number
    texts?: [number, string][]
  }
  positions?: QuoteRequestPositionPayload[]
  buyer: {
    name: string
    phone?: string
    email?: string
  }
  comment?: string
}

export interface QuoteRequestOptions {
  /** Base URL of the quote Worker (e.g. `https://quotes.osnovacpq.com`). */
  quoteApiUrl: string
  /** Organization publishable API key (`osn_pk_...`). */
  apiKey: string
  /** Preferred language for error recovery sentences (`Accept-Language`). */
  language?: 'en' | 'uk'
  /** Optional custom `fetch` implementation. */
  fetch?: typeof fetch
  /** Optional abort signal. */
  signal?: AbortSignal
}

export class QuoteRequestError extends HttpError {
  readonly reason?: string | undefined
  readonly position?: number | undefined
  readonly retryAfter?: number | undefined
  readonly requestId?: string | undefined

  constructor(
    status: number,
    code: string,
    userMessage?: string,
    field?: string,
    extra?: { reason?: string; position?: number; retryAfter?: number; requestId?: string },
  ) {
    super(status, code, userMessage, field)
    this.name = 'QuoteRequestError'
    this.reason = extra?.reason
    this.position = extra?.position
    this.retryAfter = extra?.retryAfter
    this.requestId = extra?.requestId
  }
}

/**
 * Submit an anonymous buyer quote request to `POST /v1/quote-requests` using a publishable key.
 * All configuration validation and pricing happens server-side in the Rust/Wasm solver.
 */
export async function requestQuote(
  body: QuoteRequestPayload | QuoteRequestCreateRequest,
  options: QuoteRequestOptions,
): Promise<QuoteRequestCreateReply> {
  const fetchFn = options.fetch ?? globalThis.fetch
  const url = `${options.quoteApiUrl.replace(/\/+$/, '')}/v1/quote-requests`
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    authorization: `Bearer ${options.apiKey}`,
  }
  if (options.language) headers['accept-language'] = options.language

  let res: Response
  try {
    res = await fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      ...(options.signal ? { signal: options.signal } : {}),
    })
  } catch (err) {
    if (options.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw new AbortError()
    }
    throw new NetworkError('Network request failed', err)
  }

  const requestId = res.headers.get('x-request-id') ?? undefined
  const retryAfterRaw = res.headers.get('retry-after')
  const retryAfter = retryAfterRaw !== null && /^\d+$/.test(retryAfterRaw) ? Number(retryAfterRaw) : undefined

  let parsed: unknown
  try {
    parsed = await res.json()
  } catch (err) {
    if (!res.ok) {
      throw new QuoteRequestError(res.status, 'HTTP_ERROR', undefined, undefined, {
        ...(retryAfter === undefined ? {} : { retryAfter }),
        ...(requestId === undefined ? {} : { requestId }),
      })
    }
    throw new ContractError('Expected JSON response from /v1/quote-requests', err)
  }

  if (!res.ok) {
    const e = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<string, unknown>
    const code = typeof e['error'] === 'string' ? e['error'] : 'HTTP_ERROR'
    const message = typeof e['message'] === 'string' ? e['message'] : undefined
    const field = typeof e['field'] === 'string' ? e['field'] : undefined
    const reason = typeof e['reason'] === 'string' ? e['reason'] : undefined
    const position = typeof e['position'] === 'number' ? e['position'] : undefined
    throw new QuoteRequestError(res.status, code, message, field, {
      ...(reason === undefined ? {} : { reason }),
      ...(position === undefined ? {} : { position }),
      ...(retryAfter === undefined ? {} : { retryAfter }),
      ...(requestId === undefined ? {} : { requestId }),
    })
  }

  const obj = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<string, unknown>
  if (typeof obj['id'] !== 'string' || typeof obj['status'] !== 'string' || typeof obj['created_at'] !== 'string') {
    throw new ContractError('Malformed quote request reply')
  }
  return obj as unknown as QuoteRequestCreateReply
}
