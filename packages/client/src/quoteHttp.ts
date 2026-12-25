// The HTTP exchange with the quote service, shared by ./quote-request and ./quotes: one call, no retry (spec 023), and one error
// class for a refusal. Transport only (rules 2, 107). A reply body or a parse error (which quotes the body) never goes into an error.
import { AbortError, ContractError, HttpError, NetworkError } from './errors'

/** What a refusal of the quote service says besides its status, code, sentence and field. */
export interface QuoteErrorDetails {
  /** For `CONFIGURATION_NOT_QUOTABLE`: the engine's own code. */
  reason?: string
  /** 0-based position of a quote of several positions that caused the refusal. */
  position?: number
  /** Seconds to wait, from `Retry-After`. */
  retryAfter?: number
  /** The reply's `x-request-id`: give it to support. */
  requestId?: string
  /** For `APPROVAL_REQUIRED`: the policy rules the quote breaks (never a cost or a margin amount). */
  violations?: unknown[]
}

/** A refusal of the quote service: `status`, `code`, `field` and `requestId` of an `HttpError`, and what else the reply says. */
export class QuoteError extends HttpError {
  /** For `CONFIGURATION_NOT_QUOTABLE`: the engine's own code. */
  readonly reason?: string | undefined
  /** 0-based position of a quote of several positions that caused the refusal. */
  readonly position?: number | undefined
  /** Seconds to wait, from `Retry-After`. */
  readonly retryAfter?: number | undefined
  /** For `APPROVAL_REQUIRED`: the policy rules the quote breaks. */
  readonly violations?: unknown[] | undefined

  constructor(status: number, code: string, userMessage?: string, field?: string, extra?: QuoteErrorDetails) {
    super(status, code, userMessage, field, extra?.requestId)
    this.name = 'QuoteError'
    this.reason = extra?.reason
    this.position = extra?.position
    this.retryAfter = extra?.retryAfter
    this.violations = extra?.violations
  }
}

type ErrorClass = new (status: number, code: string, userMessage?: string, field?: string, extra?: QuoteErrorDetails) => QuoteError

/** A broken or aborted exchange: the caller's abort is an `AbortError`, anything else a `NetworkError`. */
export function broken(err: unknown, signal: AbortSignal | undefined): AbortError | NetworkError {
  if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) return new AbortError()
  return new NetworkError('Network request failed', err)
}

/** The JSON body of a 2xx reply. */
export async function readReply(res: Response, signal: AbortSignal | undefined, path: string): Promise<Record<string, unknown>> {
  let parsed: unknown
  try {
    parsed = await res.json()
  } catch (err) {
    // a body that breaks off is the network's failure (the same request can be sent again), a body that is no JSON the service's
    if (signal?.aborted || (err as Error | undefined)?.name !== 'SyntaxError') throw broken(err, signal)
    throw new ContractError(`Expected JSON response from ${path}`)
  }
  if (typeof parsed !== 'object' || parsed === null) throw new ContractError(`Expected a JSON object from ${path}`)
  return parsed as Record<string, unknown>
}

async function refusal(res: Response, signal: AbortSignal | undefined, Refused: ErrorClass): Promise<Error> {
  let parsed: unknown
  try {
    parsed = await res.json()
  } catch {
    if (signal?.aborted) return new AbortError()
  }
  const e = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<string, unknown>
  const text = (key: string): string | undefined => (typeof e[key] === 'string' ? (e[key] as string) : undefined)
  const extra: QuoteErrorDetails = {}
  const reason = text('reason')
  if (reason !== undefined) extra.reason = reason
  if (typeof e['position'] === 'number') extra.position = e['position']
  if (Array.isArray(e['violations'])) extra.violations = e['violations']
  const retryAfter = res.headers.get('retry-after')
  if (retryAfter !== null && /^\d+$/.test(retryAfter)) extra.retryAfter = Number(retryAfter)
  const requestId = res.headers.get('x-request-id')
  if (requestId !== null) extra.requestId = requestId
  return new Refused(res.status, text('error') ?? 'HTTP_ERROR', text('message'), text('field'), extra)
}

/** One request, never repeated. A reply outside 2xx is thrown as `Refused`; the body of a 2xx reply is left unread. */
export async function send(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  signal: AbortSignal | undefined,
  Refused: ErrorClass,
): Promise<Response> {
  let res: Response
  try {
    res = await fetchFn(url, signal ? { ...init, signal } : init)
  } catch (err) {
    throw broken(err, signal)
  }
  if (!res.ok) throw await refusal(res, signal, Refused)
  return res
}
