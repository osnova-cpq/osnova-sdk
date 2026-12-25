// Feature 037 + Package S2: `osnova pull | diff | push | check | publish` of a catalog source file, so a catalog can
// live in Git and be applied/checked/published from CI. Prefers OSNOVA_AUTHORING_KEY (a catalog-scoped osn_ak_ key
// verified in PostgreSQL via SECURITY DEFINER RPCs), and still accepts OSNOVA_SESSION or OSNOVA_REFRESH_TOKEN.
// No key or token is ever printed.
import * as fs from 'node:fs'
import { canonicalSource } from '@osnova-cpq/api-types'
import { AuthError, RemoteError, UsageError, jsonErrorEnvelope } from './errors'

export interface SourceArgs {
  catalog?: string | undefined
  file?: string | undefined
  check?: boolean | undefined
  revision?: string | undefined
  wait?: string | undefined
  json?: boolean | undefined
}

export interface SourceDeps {
  fetch: typeof globalThis.fetch
  env: Record<string, string | undefined>
  log: (line: string) => void
  error: (line: string) => void
  pause?: ((ms: number) => Promise<void>) | undefined
  timeoutMs?: number | undefined
  retryBaseDelayMs?: number | undefined
}

type Json = Record<string, unknown>

const DEFAULT_TIMEOUT_MS = 30_000
const DEFAULT_MAX_RETRIES = 3
const DEFAULT_RETRY_BASE_MS = 250
const DEFAULT_RETRY_MAX_MS = 10_000
const DEFAULT_MAX_RETRY_AFTER_MS = 30_000

const FINISHED_STATES = new Set(['succeeded', 'unchanged', 'rejected', 'failed'])
const ATTEMPT_COLUMNS = 'id,catalog_id,mode,state,version,problems_total,result,error_message,requested_at,finished_at'

/** RFC 9110 §10.2.3: delay-seconds or HTTP-date, capped at `maxMs`. Zero, past, or malformed returns undefined. */
export function parseRetryAfterMs(header: string | null | undefined, maxMs = DEFAULT_MAX_RETRY_AFTER_MS): number | undefined {
  const v = header?.trim() ?? ''
  const ms = /^\d+$/.test(v)
    ? Number(v) * 1_000
    : /^[a-z]/i.test(v)
      ? Date.parse(v.replace(/( GMT)?$/, ' GMT')) - Date.now()
      : 0
  return ms > 0 ? Math.min(maxMs, ms) : undefined
}

function isTransientStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599)
}

function isTimeoutError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { name?: unknown }).name === 'TimeoutError')
}

async function fetchOnceWithTimeout(
  fetchFn: typeof globalThis.fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const signal = AbortSignal.timeout(timeoutMs)
  const pending = fetchFn(url, { ...init, signal })
  let onAbort: (() => void) | undefined
  const timedOut = new Promise<never>((_, reject) => {
    onAbort = () => {
      const reason = signal.reason
      reject(isTimeoutError(reason) ? reason : Object.assign(new Error(`timeout ${timeoutMs}ms`), { name: 'TimeoutError' }))
    }
    if (signal.aborted) {
      onAbort()
    } else {
      signal.addEventListener('abort', onAbort, { once: true })
    }
  })
  return Promise.race([pending, timedOut]).finally(() => {
    if (onAbort) signal.removeEventListener('abort', onAbort)
  })
}

async function fetchWithGuards(
  d: SourceDeps,
  url: string,
  init: RequestInit,
  opts: { retryable: boolean },
): Promise<Response> {
  const timeoutMs = d.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const maxRetries = opts.retryable ? DEFAULT_MAX_RETRIES : 0
  const baseDelayMs = d.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_MS
  const pause = d.pause ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))

  for (let attempt = 0; ; attempt++) {
    let res: Response | undefined
    let failure: unknown
    try {
      res = await fetchOnceWithTimeout(d.fetch, url, init, timeoutMs)
      if (!isTransientStatus(res.status)) return res
    } catch (err) {
      failure = err
    }

    if (attempt >= maxRetries) {
      if (res) return res
      throw failure
    }

    const delayMs =
      parseRetryAfterMs(res?.headers.get('retry-after'), DEFAULT_MAX_RETRY_AFTER_MS) ??
      Math.min(DEFAULT_RETRY_MAX_MS, baseDelayMs * 2 ** attempt)
    await pause(delayMs)
  }
}

function supabaseConfig(d: SourceDeps): { base: string; anon: string } {
  const base = d.env.OSNOVA_SUPABASE_URL?.replace(/\/$/, '')
  const anon = d.env.OSNOVA_ANON_KEY
  if (!base || !anon) throw new UsageError('Set OSNOVA_SUPABASE_URL and OSNOVA_ANON_KEY (the public anon key).')
  return { base, anon }
}

function authoringKey(d: SourceDeps): string | undefined {
  const key = d.env.OSNOVA_AUTHORING_KEY?.trim()
  return key ? key : undefined
}

async function session(d: SourceDeps, base: string, anon: string): Promise<string> {
  const direct = d.env.OSNOVA_SESSION?.trim()
  if (direct) return direct
  const refresh = d.env.OSNOVA_REFRESH_TOKEN?.trim()
  if (!refresh) throw new UsageError('Set OSNOVA_AUTHORING_KEY, OSNOVA_SESSION (an access token), or OSNOVA_REFRESH_TOKEN.')
  const res = await fetchWithGuards(
    d,
    `${base}/auth/v1/token?grant_type=refresh_token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anon },
      body: JSON.stringify({ refresh_token: refresh }),
    },
    { retryable: false },
  )
  const body = (await res.json().catch(() => null)) as Json | null
  if (res.status === 401) throw new AuthError('The refresh token was refused. Sign in again for a new one.')
  if (!res.ok || typeof body?.access_token !== 'string') {
    throw res.status >= 500
      ? new RemoteError('the request failed')
      : new AuthError('The refresh token was refused. Sign in again for a new one.')
  }
  // a refresh token works once: the rest of this run uses the access token it gave
  d.env = { ...d.env, OSNOVA_SESSION: body.access_token }
  return body.access_token
}

function parseRemoteError(body: unknown): { code: string; message: string } {
  const msg = typeof (body as Json | null)?.message === 'string' ? (body as Json).message as string : ''
  return /^[A-Z_]{3,64}$/.test(msg)
    ? { code: msg, message: msg }
    : { code: 'REMOTE_ERROR', message: 'the request failed' }
}

async function rpc(d: SourceDeps, fn: string, args: Json, ak?: string, retryable = false): Promise<unknown> {
  const { base, anon } = supabaseConfig(d)
  const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: anon }
  let payload = args
  if (ak) {
    payload = { raw_key: ak, ...args }
  } else {
    const token = await session(d, base, anon)
    headers.Authorization = `Bearer ${token}`
  }
  const res = await fetchWithGuards(
    d,
    `${base}/rest/v1/rpc/${fn}`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    },
    { retryable },
  )
  const body = (await res.json().catch(() => null)) as unknown
  if (res.status === 401) throw new AuthError(ak ? 'The authoring key was refused.' : 'The session was refused. Refresh it and try again.')
  if (!res.ok || body === null) {
    const parsed = parseRemoteError(body)
    throw new RemoteError(parsed.message, parsed.code)
  }
  return body
}

async function readAttempt(d: SourceDeps, attemptId: string, ak?: string): Promise<Json | null> {
  if (ak) {
    const rows = (await rpc(d, 'authoring_get_publish_attempt', { attempt_id: attemptId }, ak, true)) as unknown
    if (Array.isArray(rows)) return (rows[0] as Json | undefined) ?? null
    return rows && typeof rows === 'object' ? (rows as Json) : null
  }
  const { base, anon } = supabaseConfig(d)
  const token = await session(d, base, anon)
  const res = await fetchWithGuards(
    d,
    `${base}/rest/v1/publish_attempts?id=eq.${encodeURIComponent(attemptId)}&select=${ATTEMPT_COLUMNS}`,
    { headers: { apikey: anon, Authorization: `Bearer ${token}`, Accept: 'application/json' } },
    { retryable: true },
  )
  if (res.status === 401) throw new AuthError('The session was refused. Refresh it and try again.')
  if (!res.ok) throw new RemoteError('the request failed')
  const rows = (await res.json().catch(() => null)) as unknown
  return Array.isArray(rows) ? ((rows[0] as Json | undefined) ?? null) : null
}

function report(d: SourceDeps, r: Json): number {
  const problems = (r.problems as Json[] | undefined) ?? []
  if (problems.length > 0) {
    for (const p of problems) d.error(`${String(p.code)} ${String(p.pointer) || '/'}: ${String(p.message)}`)
    if (r.truncated) d.error('More problems were found; fix these and check again.')
    return 1
  }
  const lines: Array<[string, unknown]> = [['+', r.added], ['~', r.changed_items], ['-', r.removed], ['>', r.reordered]]
  for (const [mark, list] of lines) for (const c of (list as Json[] | undefined) ?? []) d.log(`${mark} ${String(c.kind)} ${String(c.key)}`)
  if (!r.changed) d.log('No change.')
  if (r.truncated) d.error('More problems were found; fix these and check again.')
  return 0
}

function reportAttempt(d: SourceDeps, mode: 'check' | 'publish', row: Json, catalog: string, json: boolean): number {
  const state = String(row.state ?? '')
  const version = typeof row.version === 'string' ? row.version : null
  const result = (row.result && typeof row.result === 'object' ? row.result : {}) as Json
  const problems = Array.isArray(result.problems) ? (result.problems as Json[]) : []
  const warnings = Array.isArray(result.example_warnings) ? (result.example_warnings as Json[]) : []
  if (state === 'succeeded' || state === 'unchanged') {
    if (json) {
      d.log(JSON.stringify({
        ok: true,
        command: mode,
        mode,
        catalog,
        attempt_id: row.id ?? null,
        state,
        version,
        warnings,
      }))
      return 0
    }
    if (mode === 'check') {
      d.log(`Check passed${version ? ` (version ${version})` : ''}.`)
    } else if (state === 'unchanged') {
      d.log(`No change${version ? ` (version ${version})` : ''}.`)
    } else {
      d.log(`Published${version ? ` (version ${version})` : ''}.`)
    }
    for (const w of warnings) {
      d.error(`Warning: ${String(w.code ?? 'EXAMPLE_WARNING')}${w.item ? ` (${String(w.item)})` : ''}: ${String(w.message ?? '')}`)
    }
    return 0
  }
  if (state === 'rejected') {
    if (json) {
      const total = Number(row.problems_total ?? problems.length)
      d.error(jsonErrorEnvelope('VALIDATION_FAILED', `Rejected (${total} problems).`, {
        attempt_id: row.id ?? null,
        problems,
        problems_total: total,
      }))
      return 1
    }
    for (const p of problems) {
      d.error(`${String(p.code ?? 'PROBLEM')}${p.item ? ` (${String(p.item)})` : ''}: ${String(p.message ?? '')}`)
    }
    if (problems.length === 0) d.error(`Rejected (${String(row.problems_total ?? 0)} problems).`)
    return 1
  }
  if (state === 'failed') {
    const msg = typeof row.error_message === 'string' && row.error_message ? row.error_message : 'publish failed'
    if (json) {
      d.error(jsonErrorEnvelope('PUBLISH_FAILED', msg, { attempt_id: row.id ?? null }))
      return 1
    }
    d.error(`Failed: ${msg}`)
    return 1
  }
  const msg = `Still ${state || 'queued'} (attempt ${String(row.id ?? '')}).`
  if (json) {
    d.error(jsonErrorEnvelope('TIMEOUT', msg, { attempt_id: row.id ?? null, state: state || 'queued' }))
    return 1
  }
  d.error(msg)
  return 1
}

export async function runSourceCommand(command: string, args: SourceArgs, deps: SourceDeps): Promise<number> {
  const d: SourceDeps = { ...deps, error: (line) => (deps.error ?? console.error)(line) }
  const json = Boolean(args.json)
  try {
    const ak = authoringKey(d)
    if (command === 'check' || command === 'publish') {
      if (!args.catalog) throw new UsageError(`osnova ${command} needs --catalog <uuid>.`)
      const waitSec = args.wait !== undefined ? Number(args.wait) : 60
      if (!Number.isFinite(waitSec) || waitSec < 0) throw new UsageError('--wait must be a non-negative number of seconds.')
      const pause = d.pause ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
      const deadlineMs = waitSec * 1_000
      let waited = 0
      const attempt = async () => {
        const id = await rpc(d, ak ? 'authoring_request_publish' : 'request_publish', { catalog: args.catalog, mode: command }, ak)
        if (typeof id !== 'string') throw new RemoteError('the request failed')
        let row = await readAttempt(d, id, ak)
        // already running at the first look: it may be an earlier request, which reads the draft as it was when it started
        const earlier = row?.state === 'running'
        for (; row !== null && !FINISHED_STATES.has(String(row.state)) && waited < deadlineMs; waited += 1_000) {
          await pause(1_000)
          row = await readAttempt(d, id, ak)
        }
        if (!row) throw new RemoteError('NOT_FOUND', 'NOT_FOUND')
        return { row, earlier }
      }
      const first = await attempt()
      if (!first.earlier) return reportAttempt(d, command, first.row, args.catalog, json)
      if (!FINISHED_STATES.has(String(first.row.state))) {
        const msg = `A ${command} was already running (attempt ${String(first.row.id ?? '')}) and may not include your last changes. Run osnova ${command} again when it ends.`
        if (json) {
          d.error(jsonErrorEnvelope('TIMEOUT', msg, { attempt_id: first.row.id ?? null, state: String(first.row.state ?? 'running') }))
        } else {
          d.error(msg)
        }
        return 1
      }
      const { row } = await attempt()
      // nothing new since the first one: that one was up to date, so its result is the answer
      return reportAttempt(d, command, row.state === 'unchanged' && row.version === first.row.version ? first.row : row, args.catalog, json)
    }

    if (!args.catalog || !args.file) throw new UsageError(`osnova ${command} needs --catalog <uuid> and --file <path>.`)
    const revFile = `${args.file}.revision`
    if (command === 'pull') {
      const r = (await rpc(
        d,
        ak ? 'authoring_export_catalog_source' : 'export_catalog_source',
        { catalog: args.catalog },
        ak,
        true,
      )) as Json
      fs.writeFileSync(args.file, canonicalSource(r.source))
      fs.writeFileSync(revFile, `${String(r.draft_revision)}\n`)
      if (json) {
        d.log(JSON.stringify({
          ok: true,
          command: 'pull',
          catalog: args.catalog,
          file: args.file,
          draft_revision: r.draft_revision,
        }))
      } else {
        d.log(`Wrote ${args.file} (draft revision ${String(r.draft_revision)}).`)
      }
      return 0
    }
    if (command !== 'diff' && command !== 'push') throw new UsageError(`Unknown command ${command}.`)
    const source = JSON.parse(fs.readFileSync(args.file, 'utf8')) as unknown
    const revText = args.revision ?? (fs.existsSync(revFile) ? fs.readFileSync(revFile, 'utf8').trim() : '')
    if (!/^[0-9]{1,18}$/.test(revText)) throw new UsageError(`Give --revision <n> or keep ${revFile} from osnova pull.`)
    const checkOnly = command === 'diff' || Boolean(args.check)
    const r = (await rpc(
      d,
      ak ? 'authoring_import_catalog_source' : 'import_catalog_source',
      { catalog: args.catalog, source, expected_revision: Number(revText), check_only: checkOnly },
      ak,
      checkOnly,
    )) as Json
    if (json) {
      const problems = (r.problems as Json[] | undefined) ?? []
      if (problems.length > 0) {
        d.error(jsonErrorEnvelope('VALIDATION_FAILED', `${problems.length} problem(s) found.`, {
          problems,
          truncated: Boolean(r.truncated),
        }))
        return 1
      }
      if (r.written) {
        fs.writeFileSync(revFile, `${String(r.draft_revision)}\n`)
      }
      d.log(JSON.stringify({
        ok: true,
        command,
        catalog: args.catalog,
        file: args.file,
        ...(command === 'push' ? { check_only: checkOnly, written: Boolean(r.written) } : {}),
        changed: Boolean(r.changed),
        draft_revision: r.draft_revision,
        added: r.added ?? [],
        changed_items: r.changed_items ?? [],
        removed: r.removed ?? [],
        reordered: r.reordered ?? [],
        problems: [],
      }))
      return 0
    }
    const code = report(d, r)
    if (code === 0 && r.written) {
      fs.writeFileSync(revFile, `${String(r.draft_revision)}\n`)
      d.log(`Replaced the draft (draft revision ${String(r.draft_revision)}). Publish it to make it live.`)
    }
    return code
  } catch (e) {
    const emitErr = (code: string, message: string, exitCode: number): number => {
      if (json) d.error(jsonErrorEnvelope(code, message))
      else d.error(message)
      return exitCode
    }
    if (e instanceof UsageError) return emitErr(e.code, e.message, 2)
    if (e instanceof AuthError) return emitErr(e.code, e.message, 4)
    if (e instanceof RemoteError) return emitErr(e.code, json ? e.message : `Refused: ${e.message}`, 1)
    if (e instanceof SyntaxError) return emitErr('INVALID_JSON', `${args.file} is not valid JSON.`, 2)
    if (e instanceof Error && 'syscall' in e && 'path' in e) {
      return emitErr('IO_ERROR', `${String(e.path)} cannot be ${command === 'pull' ? 'written' : 'opened'}. Check the path.`, 1)
    }
    if (isTimeoutError(e)) {
      return emitErr('TIMEOUT', 'The request timed out. Check the address and try again.', 1)
    }
    return emitErr('NETWORK_ERROR', 'The request failed. Check the address and try again.', 1)
  }
}
