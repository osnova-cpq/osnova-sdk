// Feature 027, FR-005: a client built against today's contract keeps working when a later release adds a value to an open
// list or a member to a reply object. The published (precompiled) validators are the ones a customer runs.
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  parseApprovalSubmitReply,
  parseApprovalDetail,
  parseQuoteFunnel,
  parseQuoteParts,
  parseAssetError,
  parseCatalogDocument,
  parseDealEvaluation,
  parseErrorResponse,
  parseEvaluateRequest,
  parseEvaluateResponse,
  parseQuoteErrorResponse,
  parseVisualResolution,
} from '../src'
import { examplesDir, readJson, schemaFiles, schemasDir } from './load'

type Json = any // eslint-disable-line @typescript-eslint/no-explicit-any
const example = (name: string): Json => structuredClone(readJson(join(examplesDir, `${name}.json`))) as Json

/** Every object of a document gets a member this release does not know. */
function addMembers(n: unknown): void {
  if (Array.isArray(n)) return n.forEach(addMembers)
  if (n === null || typeof n !== 'object') return
  const o = n as Json
  for (const [k, v] of Object.entries(o)) if (k !== 'ext') addMembers(v) // `ext` is a namespaced map, not a reply object
  if (!Array.isArray(o) && !Object.keys(o).every((k) => /^[a-z][a-z0-9_-]*:/.test(k))) o['future_member'] = { anything: [1, 'two', null] }
}

describe('replies tolerate members a later release adds', () => {
  const cases: [string, (d: unknown) => { ok: boolean }, string][] = [
    ['evaluate-valid-trace', parseEvaluateResponse, 'a priced reply with its trace'],
    ['evaluate-valid-why', parseEvaluateResponse, 'a reply with reasons'],
    ['evaluate-valid-hidden', parseEvaluateResponse, 'a reply with hidden questions'],
    ['evaluate-invalid', parseEvaluateResponse, 'an invalid reply with a conflict'],
    ['evaluate-valid-refused', parseEvaluateResponse, 'a reply with answers set aside (feature 044)'],
    ['evaluate-valid-fill-defaults', parseEvaluateResponse, 'a reply with defaults filled (feature 044)'],
    ['error-unsupported-version', parseErrorResponse, 'an error reply'],
    ['catalog-document', parseCatalogDocument, 'a catalog document'],
    ['catalog-document-visuals', parseCatalogDocument, 'a catalog document with visuals'],
    ['quote-error', parseQuoteErrorResponse, 'a quote error'],
    ['approval-reply', parseApprovalSubmitReply, 'an approval reply'],
    ['approval-detail', parseApprovalDetail, 'an approval detail'],
    ['quote-funnel', parseQuoteFunnel, 'a quote funnel'],
    ['quote-parts', parseQuoteParts, 'a parts list'],
    ['deal-evaluation', parseDealEvaluation, 'a deal evaluation'],
    ['asset-error', parseAssetError, 'an asset error'],
    ['visual-resolution', parseVisualResolution, 'a visual resolution'],
  ]
  for (const [file, parse, what] of cases) {
    it(`accepts ${what} with an unknown member on every object`, () => {
      expect(parse(example(file)).ok, 'the example itself').toBe(true)
      const d = example(file)
      addMembers(d)
      const r = parse(d) as { ok: boolean; issues?: string[] }
      expect(r.ok, (r.issues ?? []).slice(0, 3).join('; ')).toBe(true)
    })
  }
})

describe('open lists accept a value a later release adds', () => {
  const FUTURE = 'A_FUTURE_VALUE'
  const reply = (file: string, mutate: (d: Json) => void, parse: (d: unknown) => { ok: boolean }) => {
    const d = example(file)
    mutate(d)
    return parse(d).ok
  }

  it('the codes of answers set aside (feature 044)', () => {
    const r = example('evaluate-valid-refused')
    expect(r.refused.numbers.length).toBeGreaterThan(0)
    r.refused.numbers[0][1] = FUTURE
    r.refused.texts = [[0, FUTURE]]
    expect(parseEvaluateResponse(r).ok).toBe(true)
  })

  it('error codes of the three APIs', () => {
    expect(reply('error-unsupported-version', (d) => (d.error = FUTURE), parseErrorResponse)).toBe(true)
    expect(parseErrorResponse({ error: FUTURE, field: 'x' }).ok).toBe(true)
    expect(parseQuoteErrorResponse({ error: FUTURE, message: 'm' }).ok).toBe(true)
    expect(parseAssetError({ error: FUTURE }).ok).toBe(true)
  })

  it('notice severity, reason codes and conflicts', () => {
    const r = example('evaluate-valid-why')
    expect(r.why.entries.length).toBeGreaterThan(0)
    r.why.entries[0].reason = FUTURE
    expect(parseEvaluateResponse(r).ok).toBe(true)
    const n = example('evaluate-valid-trace')
    n.notices = { entries: [{ rule: 1, severity: FUTURE }], truncated: false }
    expect(parseEvaluateResponse(n).ok).toBe(true)
  })

  it('feature kind, text form and constraint, number display and the catalog document vocabularies', () => {
    const d = example('catalog-document-texts')
    d.features[0].kind = FUTURE
    d.texts[0].form = FUTURE
    d.texts[0].constraint = FUTURE
    expect(parseCatalogDocument(d).ok).toBe(true)
    const n = example('catalog-document-numbers')
    n.numbers[0].display = FUTURE
    expect(parseCatalogDocument(n).ok).toBe(true)
    const r = example('catalog-document-number-rules')
    r.rules.filter((x: Json) => x.when).forEach((x: Json) => { x.when.op = FUTURE; x.when.operand = FUTURE })
    expect(parseCatalogDocument(r).ok).toBe(true)
    const v = example('catalog-document-visuals')
    v.visuals.media[0].format = FUTURE
    expect(parseCatalogDocument(v).ok).toBe(true)
    const i = example('catalog-document-images')
    i.options.find((o: Json) => o.image?.sha256).image.kind = FUTURE
    expect(parseCatalogDocument(i).ok).toBe(true)
    const l = example('catalog-document-layout')
    l.layout.steps[0].sections[0].groups[0].features[0].control = FUTURE
    expect(parseCatalogDocument(l).ok).toBe(true)
  })

  it('price line kind, billing kind and period in the catalog document', () => {
    const d = example('catalog-document')
    expect(d.price_lines.length).toBeGreaterThan(0)
    d.price_lines[0].kind = FUTURE
    expect(parseCatalogDocument(d).ok).toBe(true)
  })

  it('trace entry kind and mode, price detail kind (tagged unions)', () => {
    const t = example('evaluate-valid-trace')
    t.price.trace.entries.push({ node: 99, kind: 'surcharge', amount: 5, anything: true })
    expect(parseEvaluateResponse(t).ok, 'an unknown trace kind').toBe(true)
    const tier = t.price.trace.entries.find((e: Json) => e.kind === 'tier')
    tier.mode = FUTURE
    expect(parseEvaluateResponse(t).ok, 'an unknown tier mode').toBe(true)
    const s = example('evaluate-valid-schedules')
    s.price.detail.push({ node: 7, kind: 'ladder', steps: 3 })
    expect(parseEvaluateResponse(s).ok, 'an unknown price detail kind').toBe(true)
    // a known kind with a wrong shape is still refused: the fallback only takes kinds the release does not list
    const bad = example('evaluate-valid-schedules')
    bad.price.detail.push({ node: 7, kind: 'block', included: 'ten' })
    expect(parseEvaluateResponse(bad).ok).toBe(false)
  })

  it('replay status', () => {
    expect(schemaFiles()).toContain('replay-report.schema.json')
    const schema = readJson(join(schemasDir, 'replay-report.schema.json')) as Json
    expect(JSON.stringify(schema)).toContain('x-known-values')
  })
})

describe('requests stay closed', () => {
  it('refuses an unknown want value and an unknown member', () => {
    const base = example('evaluate-request')
    expect(parseEvaluateRequest({ ...base, want: ['domains', 'telepathy'] }).ok).toBe(false)
    expect(parseEvaluateRequest({ ...base, surprise: 1 }).ok).toBe(false)
    expect(parseEvaluateRequest(base).ok).toBe(true)
  })

  it('keeps the reply discriminator closed: a third status is a breaking change', () => {
    const d = example('evaluate-invalid')
    d.status = 'maybe'
    expect(parseEvaluateResponse(d).ok).toBe(false)
  })
})
