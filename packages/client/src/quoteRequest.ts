// Thin transport helper for anonymous buyer quote requests (POST /v1/quote-requests).
// Transport only: zero pricing, validation, or completeness logic lives here (rule 2, rule 107).
import type { QuoteRequestCreateReply, QuoteRequestCreateRequest } from '@osnova-cpq/api-types'
import { ContractError } from './errors'
import { QuoteError, readReply, send, type QuoteErrorDetails } from './quoteHttp'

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
  /**
   * Sent as `Idempotency-Key`: 1 to 255 of `A-Z a-z 0-9 . _ : -`. Send the same key with the same body to retry after a lost
   * reply, and the request is not stored twice; use a new key for a new request. The service remembers a key for 24 hours.
   */
  idempotencyKey?: string
}

export class QuoteRequestError extends QuoteError {
  constructor(status: number, code: string, userMessage?: string, field?: string, extra?: QuoteErrorDetails) {
    super(status, code, userMessage, field, extra)
    this.name = 'QuoteRequestError'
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
  if (options.idempotencyKey !== undefined) headers['idempotency-key'] = options.idempotencyKey

  const res = await send(
    fetchFn,
    url,
    { method: 'POST', headers, body: JSON.stringify(body) },
    options.signal,
    QuoteRequestError,
  )
  const obj = await readReply(res, options.signal, '/v1/quote-requests')
  if (typeof obj['id'] !== 'string' || typeof obj['status'] !== 'string' || typeof obj['created_at'] !== 'string') {
    throw new ContractError('Malformed quote request reply')
  }
  return obj as unknown as QuoteRequestCreateReply
}
