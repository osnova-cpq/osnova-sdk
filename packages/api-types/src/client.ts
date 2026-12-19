// A thin typed client for the three public routes. Every body is validated before it is typed, and
// failures are values, not exceptions, so callers handle each case or fail to compile.
import type {
  CatalogDocument,
  CatalogId,
  CurrentPointer,
  ErrorResponse,
  EvaluateRequest,
  EvaluateResponse,
  RulesetVersion,
} from './generated/types'
import {
  parseCatalogDocument,
  parseCurrentPointer,
  parseErrorResponse,
  parseEvaluateResponse,
  type Parsed,
} from './validate'

export type Failure =
  | { ok: false; kind: 'http'; status: number; error: ErrorResponse }
  | { ok: false; kind: 'contract'; status: number; issues: string[] }
  | { ok: false; kind: 'network'; message: string }

export type Outcome<T> = { ok: true; value: T } | Failure
export type CatalogOutcome =
  | { ok: true; notModified: false; value: CatalogDocument; etag: string | null }
  | { ok: true; notModified: true }
  | Failure

export interface Client {
  evaluate(request: EvaluateRequest): Promise<Outcome<EvaluateResponse>>
  getCatalog(version: RulesetVersion, options?: { ifNoneMatch?: string }): Promise<CatalogOutcome>
  getCurrent(catalogId: CatalogId): Promise<Outcome<CurrentPointer>>
}

export function createClient(baseUrl: string, fetchFn: typeof fetch = fetch): Client {
  const url = (path: string) => new URL(path, baseUrl).toString()

  async function send<T>(
    path: string,
    init: RequestInit,
    parse: (d: unknown) => Parsed<T>,
  ): Promise<{ result: Outcome<T>; response: Response | null }> {
    let response: Response
    try {
      response = await fetchFn(url(path), init)
    } catch (e) {
      return { result: { ok: false, kind: 'network', message: e instanceof Error ? e.message : String(e) }, response: null }
    }
    let body: unknown
    try {
      body = await response.json()
    } catch {
      return { result: { ok: false, kind: 'contract', status: response.status, issues: ['body is not JSON'] }, response }
    }
    if (response.ok) {
      const parsed = parse(body)
      return {
        result: parsed.ok ? parsed : { ok: false, kind: 'contract', status: response.status, issues: parsed.issues },
        response,
      }
    }
    const err = parseErrorResponse(body)
    return {
      result: err.ok
        ? { ok: false, kind: 'http', status: response.status, error: err.value }
        : { ok: false, kind: 'contract', status: response.status, issues: err.issues },
      response,
    }
  }

  return {
    async evaluate(request) {
      const { result } = await send(
        '/v1/evaluate',
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) },
        parseEvaluateResponse,
      )
      return result
    },
    async getCatalog(version, options) {
      const headers: Record<string, string> = {}
      if (options?.ifNoneMatch !== undefined) headers['if-none-match'] = options.ifNoneMatch
      let response: Response
      try {
        response = await fetchFn(url(`/v1/catalog/${version}`), { headers })
      } catch (e) {
        return { ok: false, kind: 'network', message: e instanceof Error ? e.message : String(e) }
      }
      if (response.status === 304) return { ok: true, notModified: true }
      let body: unknown
      try {
        body = await response.json()
      } catch {
        return { ok: false, kind: 'contract', status: response.status, issues: ['body is not JSON'] }
      }
      if (response.ok) {
        const parsed = parseCatalogDocument(body)
        return parsed.ok
          ? { ok: true, notModified: false, value: parsed.value, etag: response.headers.get('etag') }
          : { ok: false, kind: 'contract', status: response.status, issues: parsed.issues }
      }
      const err = parseErrorResponse(body)
      return err.ok
        ? { ok: false, kind: 'http', status: response.status, error: err.value }
        : { ok: false, kind: 'contract', status: response.status, issues: err.issues }
    },
    async getCurrent(catalogId) {
      const { result } = await send(`/v1/catalog/current/${catalogId}`, {}, parseCurrentPointer)
      return result
    },
  }
}
