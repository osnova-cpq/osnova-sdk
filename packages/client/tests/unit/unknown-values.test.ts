// Feature 027: a reply that carries values and members a later release added passes the optional validator AND hydrates
// without throwing, degrading the unknown to the SDK's "unrecognized" forms (rules 109, 115).
import { describe, expect, it } from 'vitest'
import sampleDoc from '../../../api-types/examples/catalog-document.json' with { type: 'json' }
import { Catalog } from '../../src/catalog'
import { hydrateConfiguration } from '../../src/hydrate'
import { messageFor } from '../../src/messages'
import { parseCatalogDocument, parseErrorResponse, parseEvaluateResponse } from '../../src/validate'

const RV = '0123456789abcdef0123456789abcdef'
const FUTURE = 'A_FUTURE_VALUE'
const clone = <T>(x: T): T => structuredClone(x)

/** A valid reply for the sample catalog (price line 0, features 0 and 1, rule 0 and 1), as the hydration test builds one. */
const baseReply = (): any => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
  v: 1,
  ruleset_version: RV,
  status: 'valid',
  complete: true,
  can_finalize: true,
  domains: [[0, [0, 1]], [1, [2]]],
  chosen: [[0, [0]], [1, [2]]],
  defaults_applied: [],
  notices: { entries: [], truncated: false },
  nested: [],
  price: {
    currency: 'EUR',
    total: 125000,
    lines: [[0, 125000]],
    recurring: [],
    trace: {
      entries: [{ node: 0, kind: 'fixed', line: true, amount: 125000, cause: { always: true } }],
      total: { of: [0], floored: false, truncated: false },
      truncated: false,
    },
    detail: [],
  },
  why: { entries: [{ feature: 0, option: 1, reason: 'EXCLUDED_BY_SELECTION', by_feature: 1, by_option: 2, rule: 0 }], truncated: false },
})

function withMembers(n: unknown): void {
  if (Array.isArray(n)) return n.forEach(withMembers)
  if (n === null || typeof n !== 'object') return
  const o = n as Record<string, unknown>
  for (const [k, v] of Object.entries(o)) if (k !== 'ext') withMembers(v)
  if (!Object.keys(o).every((k) => /^[a-z][a-z0-9_-]*:/.test(k))) o['future_member'] = [1, { a: null }]
}

describe('a reply from a later release', () => {
  it('passes the validator and hydrates with an unknown member on every object', () => {
    const doc = clone(sampleDoc) as any // eslint-disable-line @typescript-eslint/no-explicit-any
    const reply = baseReply()
    withMembers(doc)
    withMembers(reply)
    expect(parseCatalogDocument(doc).ok).toBe(true)
    expect(parseEvaluateResponse(reply).ok).toBe(true)
    const catalog = new Catalog(doc, RV, 'http://127.0.0.1:8789')
    expect(() => hydrateConfiguration(catalog, reply)).not.toThrow()
  })

  it('degrades an unknown reason, severity, trace kind and tier mode instead of throwing', () => {
    const doc = clone(sampleDoc) as any // eslint-disable-line @typescript-eslint/no-explicit-any
    const catalog = new Catalog(doc, RV, 'http://127.0.0.1:8789')

    const why = baseReply()
    why.why.entries[0].reason = FUTURE
    why.notices = { entries: [{ rule: doc.rules[1].idx, severity: FUTURE }], truncated: false }
    expect(parseEvaluateResponse(why).ok).toBe(true)
    const cfg = hydrateConfiguration(catalog, why)
    expect(JSON.stringify(cfg, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))).toContain(FUTURE) // kept visible, not dropped

    const trace = baseReply()
    trace.price.trace.entries.push({ node: 0, kind: 'surcharge', line: true, amount: 5, cause: { always: true } })
    trace.price.trace.entries.push({ node: 0, kind: 'tier', line: true, amount: 5, mode: FUTURE, band: 0, cause: { always: true } })
    expect(parseEvaluateResponse(trace).ok).toBe(true)
    const traced = hydrateConfiguration(catalog, trace)
    expect(traced.price?.trace?.entries.some((e) => e.kind === 'unrecognized')).toBe(true)
  })

  it('hydrates an unknown price detail kind', () => {
    const doc = clone(sampleDoc) as any // eslint-disable-line @typescript-eslint/no-explicit-any
    const catalog = new Catalog(doc, RV, 'http://127.0.0.1:8789')
    const reply = baseReply()
    reply.price.detail.push({ node: 0, kind: 'ladder', steps: 3 })
    expect(parseEvaluateResponse(reply).ok).toBe(true)
    expect(() => hydrateConfiguration(catalog, reply)).not.toThrow()
  })

  it('accepts an unknown feature kind, price line kind and display in the catalog document', () => {
    const doc = clone(sampleDoc) as any // eslint-disable-line @typescript-eslint/no-explicit-any
    doc.features[0].kind = FUTURE
    doc.price_lines[0].kind = FUTURE
    expect(parseCatalogDocument(doc).ok).toBe(true)
    expect(() => new Catalog(doc, RV, 'http://127.0.0.1:8789')).not.toThrow()
  })

  it('has a sentence for an error code it has never heard of', () => {
    expect(parseErrorResponse({ error: FUTURE }).ok).toBe(true)
    const m = messageFor(FUTURE)
    expect(m.sentence.length).toBeGreaterThan(0)
    expect(m.next.length).toBeGreaterThan(0)
  })
})
