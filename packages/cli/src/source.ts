// Feature 037 + Package S2: `osnova pull | diff | push | check | publish` of a catalog source file, so a catalog can
// live in Git and be applied/checked/published from CI. Prefers OSNOVA_AUTHORING_KEY (a catalog-scoped osn_ak_ key
// verified in PostgreSQL via SECURITY DEFINER RPCs), and still accepts OSNOVA_SESSION or OSNOVA_REFRESH_TOKEN.
// No key or token is ever printed.
import * as fs from 'node:fs'
import { canonicalSource } from '@osnova-cpq/api-types'

export interface SourceArgs {
  catalog?: string | undefined
  file?: string | undefined
  check?: boolean | undefined
  revision?: string | undefined
  wait?: string | undefined
}

export interface SourceDeps {
  fetch: typeof globalThis.fetch
  env: Record<string, string | undefined>
  log: (line: string) => void
  pause?: ((ms: number) => Promise<void>) | undefined
}

type Json = Record<string, unknown>
class UsageError extends Error {}
class RemoteError extends Error {}

const FINISHED_STATES = new Set(['succeeded', 'unchanged', 'rejected', 'failed'])
const ATTEMPT_COLUMNS = 'id,catalog_id,mode,state,version,problems_total,result,error_message,requested_at,finished_at'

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
  const res = await d.fetch(`${base}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: anon },
    body: JSON.stringify({ refresh_token: refresh }),
  })
  const body = (await res.json().catch(() => null)) as Json | null
  if (!res.ok || typeof body?.access_token !== 'string') throw new UsageError('The refresh token was refused. Sign in again for a new one.')
  return body.access_token
}

function parseRemoteError(body: unknown): string {
  const msg = typeof (body as Json | null)?.message === 'string' ? (body as Json).message as string : ''
  return /^[A-Z_]{3,64}$/.test(msg) ? msg : 'the request failed'
}

async function rpc(d: SourceDeps, fn: string, args: Json, ak?: string): Promise<unknown> {
  const { base, anon } = supabaseConfig(d)
  const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: anon }
  let payload = args
  if (ak) {
    payload = { raw_key: ak, ...args }
  } else {
    const token = await session(d, base, anon)
    headers.Authorization = `Bearer ${token}`
  }
  const res = await d.fetch(`${base}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  })
  const body = (await res.json().catch(() => null)) as unknown
  if (res.status === 401) throw new UsageError(ak ? 'The authoring key was refused.' : 'The session was refused. Refresh it and try again.')
  if (!res.ok || body === null) {
    throw new RemoteError(parseRemoteError(body))
  }
  return body
}

async function readAttempt(d: SourceDeps, attemptId: string, ak?: string): Promise<Json | null> {
  if (ak) {
    const rows = (await rpc(d, 'authoring_get_publish_attempt', { attempt_id: attemptId }, ak)) as unknown
    if (Array.isArray(rows)) return (rows[0] as Json | undefined) ?? null
    return rows && typeof rows === 'object' ? (rows as Json) : null
  }
  const { base, anon } = supabaseConfig(d)
  const token = await session(d, base, anon)
  const res = await d.fetch(
    `${base}/rest/v1/publish_attempts?id=eq.${encodeURIComponent(attemptId)}&select=${ATTEMPT_COLUMNS}`,
    { headers: { apikey: anon, Authorization: `Bearer ${token}`, Accept: 'application/json' } },
  )
  if (res.status === 401) throw new UsageError('The session was refused. Refresh it and try again.')
  if (!res.ok) throw new RemoteError('the request failed')
  const rows = (await res.json().catch(() => null)) as unknown
  return Array.isArray(rows) ? ((rows[0] as Json | undefined) ?? null) : null
}

function report(d: SourceDeps, r: Json): number {
  const lines: Array<[string, unknown]> = [['+', r.added], ['~', r.changed_items], ['-', r.removed], ['>', r.reordered]]
  for (const [mark, list] of lines) for (const c of (list as Json[] | undefined) ?? []) d.log(`${mark} ${String(c.kind)} ${String(c.key)}`)
  const problems = (r.problems as Json[] | undefined) ?? []
  for (const p of problems) d.log(`${String(p.code)} ${String(p.pointer) || '/'}: ${String(p.message)}`)
  if (problems.length === 0 && !r.changed) d.log('No change.')
  if (r.truncated) d.log('More problems were found; fix these and check again.')
  return problems.length > 0 ? 1 : 0
}

function reportAttempt(d: SourceDeps, mode: 'check' | 'publish', row: Json): number {
  const state = String(row.state ?? '')
  const version = typeof row.version === 'string' ? row.version : null
  const result = (row.result && typeof row.result === 'object' ? row.result : {}) as Json
  const problems = Array.isArray(result.problems) ? (result.problems as Json[]) : []
  if (state === 'succeeded' || state === 'unchanged') {
    if (mode === 'check') {
      d.log(`Check passed${version ? ` (version ${version})` : ''}.`)
    } else if (state === 'unchanged') {
      d.log(`No change${version ? ` (version ${version})` : ''}.`)
    } else {
      d.log(`Published${version ? ` (version ${version})` : ''}.`)
    }
    const warnings = Array.isArray(result.example_warnings) ? (result.example_warnings as Json[]) : []
    for (const w of warnings) {
      d.log(`Warning: ${String(w.code ?? 'EXAMPLE_WARNING')}${w.item ? ` (${String(w.item)})` : ''}: ${String(w.message ?? '')}`)
    }
    return 0
  }
  if (state === 'rejected') {
    for (const p of problems) {
      d.log(`${String(p.code ?? 'PROBLEM')}${p.item ? ` (${String(p.item)})` : ''}: ${String(p.message ?? '')}`)
    }
    if (problems.length === 0) d.log(`Rejected (${String(row.problems_total ?? 0)} problems).`)
    return 1
  }
  if (state === 'failed') {
    d.log(`Failed: ${typeof row.error_message === 'string' && row.error_message ? row.error_message : 'publish failed'}`)
    return 1
  }
  d.log(`Still ${state || 'queued'} (attempt ${String(row.id ?? '')}).`)
  return 1
}

export async function runSourceCommand(command: string, args: SourceArgs, d: SourceDeps): Promise<number> {
  try {
    const ak = authoringKey(d)
    if (command === 'check' || command === 'publish') {
      if (!args.catalog) throw new UsageError(`osnova ${command} needs --catalog <uuid>.`)
      const waitSec = args.wait !== undefined ? Number(args.wait) : 60
      if (!Number.isFinite(waitSec) || waitSec < 0) throw new UsageError('--wait must be a non-negative number of seconds.')
      const attemptId = await rpc(
        d,
        ak ? 'authoring_request_publish' : 'request_publish',
        { catalog: args.catalog, mode: command },
        ak,
      )
      if (typeof attemptId !== 'string') throw new RemoteError('the request failed')
      const pause = d.pause ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
      const deadlineMs = waitSec * 1_000
      let row = await readAttempt(d, attemptId, ak)
      for (let waited = 0; row !== null && !FINISHED_STATES.has(String(row.state)) && waited < deadlineMs; waited += 1_000) {
        await pause(1_000)
        row = await readAttempt(d, attemptId, ak)
      }
      if (!row) throw new RemoteError('NOT_FOUND')
      return reportAttempt(d, command, row)
    }

    if (!args.catalog || !args.file) throw new UsageError(`osnova ${command} needs --catalog <uuid> and --file <path>.`)
    const revFile = `${args.file}.revision`
    if (command === 'pull') {
      const r = (await rpc(
        d,
        ak ? 'authoring_export_catalog_source' : 'export_catalog_source',
        { catalog: args.catalog },
        ak,
      )) as Json
      fs.writeFileSync(args.file, canonicalSource(r.source))
      fs.writeFileSync(revFile, `${String(r.draft_revision)}\n`)
      d.log(`Wrote ${args.file} (draft revision ${String(r.draft_revision)}).`)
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
    )) as Json
    const code = report(d, r)
    if (code === 0 && r.written) {
      fs.writeFileSync(revFile, `${String(r.draft_revision)}\n`)
      d.log(`Replaced the draft (draft revision ${String(r.draft_revision)}). Publish it to make it live.`)
    }
    return code
  } catch (e) {
    if (e instanceof UsageError) { d.log(e.message); return 2 }
    if (e instanceof RemoteError) { d.log(`Refused: ${e.message}`); return 1 }
    if (e instanceof SyntaxError) { d.log(`${args.file} is not valid JSON.`); return 2 }
    d.log('The request failed. Check the address and try again.')
    return 2
  }
}
