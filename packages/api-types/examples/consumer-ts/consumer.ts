// A strict consumer of the public API: current pointer -> catalog document -> evaluate with defaults.
// No casts: every value is typed by the generated types after passing a validator in the client, and every
// outcome (HTTP error, contract violation, network failure, conflict, notice) is handled by an exhaustive switch.
import {
  assertNever,
  createClient,
  type CatalogDocument,
  type CatalogId,
  type EvaluateResponse,
  type Failure,
  type Severity,
} from '../../src'

export type Notice = { severity: 'warning' | 'info'; text: string }

export type Summary =
  | { kind: 'ready'; version: string; canFinalize: boolean; complete: boolean; notices: Notice[]; chosen: string[] }
  | { kind: 'blocked'; version: string; reasons: string[] }
  | { kind: 'failed'; why: string }

export function describeSeverity(severity: Severity): string {
  switch (severity) {
    case 'error':
      return 'blocks the quote'
    case 'warning':
      return 'warns, the customer can carry on'
    case 'info':
      return 'informs'
    default:
      return 'a severity a later release added: show it, never fail' // the list is open (feature 027)
  }
}

export function describeFailure(f: Failure): string {
  switch (f.kind) {
    case 'http':
      return `the API answered ${f.status}: ${f.error.error}`
    case 'contract':
      return `the reply did not match the published contract: ${f.issues.join('; ')}`
    case 'network':
      return `could not reach the API: ${f.message}`
    default:
      return assertNever(f)
  }
}

function summarise(doc: CatalogDocument, version: string, reply: EvaluateResponse): Summary {
  switch (reply.status) {
    case 'valid': {
      const notices: Notice[] = []
      for (const n of reply.notices.entries) {
        const rule = doc.rules.find((r) => r.idx === n.rule)
        notices.push({ severity: n.severity === 'warning' ? 'warning' : 'info', text: rule?.message ?? '(no message)' })
      }
      const chosen: string[] = []
      const sets = new Set((reply.chosen ?? []).map(([feature]) => feature))
      for (const [feature, options] of reply.domains ?? []) {
        // a multiple-choice feature is listed with everything certainly chosen, whatever else may be added
        if (sets.has(feature)) continue
        const only = options.length === 1 ? options[0] : undefined
        const option = doc.options.find((o) => o.idx === only)
        const f = doc.features.find((x) => x.idx === feature)
        if (option && f) chosen.push(`${f.name}: ${option.name}`)
      }
      for (const [feature, options] of reply.chosen ?? []) {
        const f = doc.features.find((x) => x.idx === feature)
        const names = options.flatMap((idx) => doc.options.filter((o) => o.idx === idx).map((o) => o.name))
        if (f && names.length > 0) chosen.push(`${f.name}: ${names.join(' + ')}`)
      }
      return { kind: 'ready', version, canFinalize: reply.can_finalize, complete: reply.complete, notices, chosen }
    }
    case 'invalid': {
      const reasons = reply.conflicts.map((c) => {
        const names = c.selections.map(([f, o]) => {
          const feature = doc.features.find((x) => x.idx === f)
          const option = doc.options.find((x) => x.idx === o)
          return `${feature?.name ?? f} = ${option?.name ?? o}`
        })
        const limits = (c.limits ?? []).map((f) => doc.features.find((x) => x.idx === f)?.name ?? String(f))
        const text = names.length > 0 ? `these cannot be combined: ${names.join(' + ')}` : 'the catalog has no valid configuration'
        return limits.length > 0 ? `${text} (limits of ${limits.join(', ')})` : text
      })
      return { kind: 'blocked', version, reasons }
    }
    default:
      return assertNever(reply)
  }
}

export async function configure(baseUrl: string, catalog: CatalogId, fetchFn: typeof fetch = fetch): Promise<Summary> {
  const api = createClient(baseUrl, fetchFn)
  const pointer = await api.getCurrent(catalog)
  if (!pointer.ok) return { kind: 'failed', why: describeFailure(pointer) }
  const document = await api.getCatalog(pointer.value.version)
  if (!document.ok) return { kind: 'failed', why: describeFailure(document) }
  if (document.notModified) return { kind: 'failed', why: 'unexpected 304 without a conditional request' }
  const reply = await api.evaluate({
    v: 1,
    ruleset_version: pointer.value.version,
    context: { region: 'EU', currency: 'EUR' },
    selections: [],
    want: ['domains'],
    apply_defaults: true,
  })
  if (!reply.ok) return { kind: 'failed', why: describeFailure(reply) }
  return summarise(document.value, pointer.value.version, reply.value)
}
