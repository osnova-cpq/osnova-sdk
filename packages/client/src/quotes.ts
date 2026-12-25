// The optional ./quotes entry: typed calls of the quote service for a server, or for a page where a person is signed in: issue,
// read, list, PDF, buyer links, buyer requests and approvals. Transport only (rules 2, 107): a request body is sent as given,
// every figure is the service's, and nothing is retried (spec 023 FR-009). A credential, a request body and a reply body never
// go into an error, and nothing is logged.
import type {
  ApprovalDetail,
  ApprovalRequest,
  ApprovalSubmitReply,
  Quote,
  QuoteIssueReply,
  QuoteIssueRequest,
  QuoteLinkCreateReply,
  QuoteLinkCreateRequest,
  QuoteLinkRevokeReply,
  QuoteList,
  QuoteRequestDetail,
  QuoteRequestDismissReply,
  QuoteRequestList,
} from '@osnova-cpq/api-types'
import { ContractError, OsnovaError } from './errors'
import { QuoteError, broken, readReply, send } from './quoteHttp'

export { AbortError, ContractError, HttpError, NetworkError, OsnovaError } from './errors'
export { QuoteError, type QuoteErrorDetails } from './quoteHttp'
export type {
  ApprovalDetail,
  ApprovalRequest,
  ApprovalSubmitReply,
  CatalogId,
  Quote,
  QuoteIssueReply,
  QuoteIssueRequest,
  QuoteLinkCreateReply,
  QuoteLinkCreateRequest,
  QuoteLinkRevokeReply,
  QuoteList,
  QuotePosition,
  QuoteRequestDetail,
  QuoteRequestDismissReply,
  QuoteRequestList,
  RulesetVersion,
} from '@osnova-cpq/api-types'

export interface QuotesClientOptions {
  /** Address of the quote service (e.g. `https://quotes.osnovacpq.com`). */
  quoteApiUrl: string
  /** An organization secret key (`osn_sk_...`) that may issue quotes. For a server only: refused where there is a DOM. */
  secretKey?: string
  /** A signed-in person's access token, instead of `secretKey`. It expires: make a new client with the new token. */
  accessToken?: string
  /** Language of the error sentences (`Accept-Language`). */
  language?: 'en' | 'uk'
  /** Optional custom `fetch` implementation. */
  fetch?: typeof fetch
}

export interface CallOptions {
  /** Stops waiting. A call has no time limit of its own: pass `AbortSignal.timeout(ms)` for one. */
  signal?: AbortSignal
}

export interface IssueOptions extends CallOptions {
  /**
   * Sent as `Idempotency-Key`: 1 to 255 of `A-Z a-z 0-9 . _ : -`, made from your own record (an order number). After a timeout or
   * a lost reply, send the same key with the same body: the same quote comes back and no number is used. The service remembers a
   * key for 24 hours.
   */
  idempotencyKey: string
}

export interface IssuedQuote {
  quote: QuoteIssueReply
  /** True when this key had already issued the quote (`Idempotent-Replayed`). */
  replayed: boolean
}

/** One quote of a list: fewer members than `Quote`, which `get` reads. */
export interface GetQuoteOptions extends CallOptions {
  /** For a signed-in person: the organization to read. Needed for a number that two of their organizations have. */
  organizationId?: string
}

export type ListedQuote = QuoteList['quotes'][number]

export interface ListQuotesFilter extends CallOptions {
  /** Issue dates, inclusive, `YYYY-MM-DD` (UTC). */
  from?: string
  to?: string
  status?: 'issued' | 'opened' | 'accepted' | 'changes_requested' | 'expired' | 'revoked'
  /** Part of a quote number, a customer name or a catalog name. */
  q?: string
  /** `live` (the default) or `test`. */
  environment?: 'live' | 'test'
  /** Quotes per page, 1 to 50. */
  limit?: number
  /** For a signed-in person who belongs to several organizations: only this one's. A secret key always reads its own. */
  organizationId?: string
  /** `next_cursor` of the page before. */
  cursor?: string
}

export interface ListRequestsFilter extends CallOptions {
  status?: 'new' | 'quoted' | 'dismissed'
  /** `live` (the default) or `test`. */
  environment?: 'live' | 'test'
  /** Requests per page, 1 to 50. */
  limit?: number
  /** For a signed-in person who belongs to several organizations: only this one's. A secret key always reads its own. */
  organizationId?: string
  /** `next_cursor` of the page before. */
  cursor?: string
}

/** The reply of `createLink`. Every path is on the quote service: put `quoteApiUrl` before it. It is shown only once. */
export type QuoteLink = QuoteLinkCreateReply & {
  /** The buyer's page: the quote, its PDF and the buttons to accept it or ask for changes. */
  page_url?: string
}

export interface QuotesClient {
  /** `POST /v1/quotes`. The body is sent as given: send the defaults the engine applied as ordinary selections. */
  issue(body: QuoteIssueRequest, options: IssueOptions): Promise<IssuedQuote>
  /** `GET /v1/quotes/{id}`, by id or by number (`Q-2026-00042`). */
  get(idOrNumber: string, options?: GetQuoteOptions): Promise<Quote>
  /** Every quote that matches, newest first, one page at a time behind the iterator. */
  list(filter?: ListQuotesFilter): AsyncGenerator<ListedQuote, void, undefined>
  /** One page of `list`. */
  listPage(filter?: ListQuotesFilter): Promise<QuoteList>
  /** The bytes of the stored PDF. Takes the quote's `id`, not its number. */
  pdf(quoteId: string, options?: CallOptions): Promise<Uint8Array>
  /** A new buyer link (default 30 days). Takes the quote's `id`, not its number. */
  createLink(quoteId: string, body?: QuoteLinkCreateRequest, options?: CallOptions): Promise<QuoteLink>
  /** The link stops working at once. Revoking twice is harmless. */
  revokeLink(linkId: string, options?: CallOptions): Promise<QuoteLinkRevokeReply>
  /** Every buyer request that matches, newest first. */
  listRequests(filter?: ListRequestsFilter): AsyncGenerator<QuoteRequestDetail, void, undefined>
  /** One page of `listRequests`, with the counts (`new_count`). */
  listRequestsPage(filter?: ListRequestsFilter): Promise<QuoteRequestList>
  /** One buyer request, by its id. */
  getRequest(requestId: string, options?: CallOptions): Promise<QuoteRequestDetail>
  /** To close a request with a quote instead, issue with `quote_request_id`. */
  dismissRequest(requestId: string, reason?: string, options?: CallOptions): Promise<QuoteRequestDismissReply>
  /** `POST /v1/approvals`. A person decides it; issue afterwards with `approval_request_id`. */
  requestApproval(body: ApprovalRequest, options?: CallOptions): Promise<ApprovalSubmitReply>
  /** Where an approval request stands. */
  getApproval(approvalId: string, options?: CallOptions): Promise<ApprovalDetail>
}

// the characters of a bearer credential as the quote service reads it: anything else would make `fetch` throw with the header's text
const BEARER = /^[A-Za-z0-9._~+/-]+=*$/

function credentialOf({ secretKey, accessToken }: QuotesClientOptions): string {
  const credential = secretKey ?? accessToken
  const refuse = (code: string, sentence: string, field: string): never => {
    throw new OsnovaError(code, sentence, field)
  }
  const field = secretKey !== undefined ? 'secretKey' : 'accessToken'
  if (typeof credential !== 'string' || (secretKey !== undefined && accessToken !== undefined)) {
    return refuse('UNAUTHENTICATED', 'Pass exactly one of secretKey and accessToken.', field)
  }
  if (credential.startsWith('osn_pk_')) {
    return refuse('KEY_KIND_NOT_ALLOWED', 'A publishable key (osn_pk_...) cannot issue or read quotes.', field)
  }
  if (!BEARER.test(credential)) return refuse('UNAUTHENTICATED', `${field} is empty or has spaces or line breaks.`, field)
  if (secretKey === undefined) {
    if (credential.startsWith('osn_')) return refuse('KEY_KIND_NOT_ALLOWED', 'accessToken takes a person\'s token, not a key.', field)
    return credential
  }
  if (!credential.startsWith('osn_sk_')) return refuse('KEY_KIND_NOT_ALLOWED', 'secretKey takes a secret key (osn_sk_...).', field)
  if (typeof document !== 'undefined') {
    return refuse('KEY_KIND_NOT_ALLOWED', 'A secret key must stay on your server: it is refused in a page.', field)
  }
  return credential
}

/** An id or a number as one path segment; anything that could name another route is refused before it is sent. */
function segment(value: string, field: string): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9-]+$/.test(value) || value === 'follow-up' || value === 'funnel') {
    throw new OsnovaError('MALFORMED_REQUEST', `${field} is not an id the quote service gives.`, field)
  }
  return value
}

function query(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams()
  for (const [name, value] of Object.entries(params)) if (value !== undefined) q.set(name, String(value))
  const text = q.toString()
  return text === '' ? '' : `?${text}`
}

/**
 * Typed calls of the quote service. Pass `secretKey` (a server) or `accessToken` (a signed-in person): a publishable key, and a
 * secret key where there is a DOM, are refused here, before any request.
 */
export function createQuotesClient(options: QuotesClientOptions): QuotesClient {
  // held here and nowhere on the returned object, so printing the client shows no credential
  const authorization = `Bearer ${credentialOf(options)}`
  const base = options.quoteApiUrl.replace(/\/+$/, '')
  const { language, fetch: custom } = options
  // no receiver: a browser throws "Illegal invocation" on a method call of fetch
  const fetchFn: typeof fetch = (input, init) => (custom ?? fetch)(input, init)

  const request = (
    method: 'GET' | 'POST',
    path: string,
    signal: AbortSignal | undefined,
    body?: object,
    extra?: Record<string, string>,
  ): Promise<Response> => {
    const headers: Record<string, string> = { authorization, ...extra }
    if (language) headers['accept-language'] = language
    if (body !== undefined) headers['content-type'] = 'application/json'
    const init: RequestInit = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }
    return send(fetchFn, `${base}${path}`, init, signal, QuoteError)
  }

  /** The JSON reply of one call, checked for the member every such reply has. */
  const call = async <T>(
    method: 'GET' | 'POST',
    path: string,
    member: keyof T & string,
    signal: AbortSignal | undefined,
    body?: object,
  ): Promise<T> => {
    const route = path.split('?')[0]!
    const reply = await readReply(await request(method, path, signal, body), signal, route)
    if (reply[member] === undefined) throw new ContractError(`The reply of ${route} has no ${member}.`)
    return reply as T
  }

  const listPage = async ({ signal, organizationId, ...f }: ListQuotesFilter = {}): Promise<QuoteList> =>
    call<QuoteList>('GET', `/v1/quotes${query({ ...f, organization_id: organizationId })}`, 'quotes', signal)

  const listRequestsPage = async ({ signal, organizationId, ...f }: ListRequestsFilter = {}): Promise<QuoteRequestList> =>
    call<QuoteRequestList>('GET', `/v1/quote-requests${query({ ...f, organization_id: organizationId })}`, 'items', signal)

  return {
    async issue(body, { idempotencyKey, signal }) {
      // checked here because a missing key would be sent as the text "undefined", one key for every quote
      if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9._:-]{1,255}$/.test(idempotencyKey)) {
        throw new OsnovaError('MALFORMED_REQUEST', 'idempotencyKey is 1 to 255 of A-Z a-z 0-9 . _ : -', 'Idempotency-Key')
      }
      const res = await request('POST', '/v1/quotes', signal, body, { 'idempotency-key': idempotencyKey })
      const reply = await readReply(res, signal, '/v1/quotes')
      if (typeof reply['id'] !== 'string' || typeof reply['number'] !== 'string') {
        throw new ContractError('The reply of /v1/quotes has no quote.')
      }
      return { quote: reply as unknown as QuoteIssueReply, replayed: res.headers.get('idempotent-replayed') === 'true' }
    },

    async get(idOrNumber, o) {
      return call<Quote>('GET', `/v1/quotes/${segment(idOrNumber, 'idOrNumber')}${query({ organization_id: o?.organizationId })}`, 'number', o?.signal)
    },

    async *list(filter = {}) {
      let cursor = filter.cursor
      do {
        const page = await listPage(cursor === undefined ? filter : { ...filter, cursor })
        yield* page.quotes
        cursor = page.next_cursor ?? undefined
      } while (cursor !== undefined)
    },

    listPage,

    async pdf(quoteId, o) {
      const res = await request('GET', `/v1/quotes/${segment(quoteId, 'quoteId')}/pdf`, o?.signal)
      try {
        return new Uint8Array(await res.arrayBuffer())
      } catch (err) {
        throw broken(err, o?.signal)
      }
    },

    async createLink(quoteId, body = {}, o) {
      return call<QuoteLink>('POST', `/v1/quotes/${segment(quoteId, 'quoteId')}/links`, 'url', o?.signal, body)
    },

    async revokeLink(linkId, o) {
      return call<QuoteLinkRevokeReply>('POST', `/v1/quote-links/${segment(linkId, 'linkId')}/revoke`, 'revoked_at', o?.signal)
    },

    async *listRequests(filter = {}) {
      let cursor = filter.cursor
      do {
        const page = await listRequestsPage(cursor === undefined ? filter : { ...filter, cursor })
        yield* page.items
        cursor = page.next_cursor ?? undefined
      } while (cursor !== undefined)
    },

    listRequestsPage,

    async getRequest(requestId, o) {
      return call<QuoteRequestDetail>('GET', `/v1/quote-requests/${segment(requestId, 'requestId')}`, 'status', o?.signal)
    },

    async dismissRequest(requestId, reason, o) {
      const path = `/v1/quote-requests/${segment(requestId, 'requestId')}/dismiss`
      return call<QuoteRequestDismissReply>('POST', path, 'status', o?.signal, reason === undefined ? {} : { reason })
    },

    async requestApproval(body, o) {
      return call<ApprovalSubmitReply>('POST', '/v1/approvals', 'id', o?.signal, body)
    },

    async getApproval(approvalId, o) {
      return call<ApprovalDetail>('GET', `/v1/approvals/${segment(approvalId, 'approvalId')}`, 'state', o?.signal)
    },
  }
}
