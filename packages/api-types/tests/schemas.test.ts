import Ajv2020 from 'ajv/dist/2020.js'
import { describe, expect, it } from 'vitest'
import { examplesDir, readJson, schemaFiles, schemasDir, readSchema, registerKeywords } from './load'
import { join } from 'node:path'

// RFC 3339 date-time, the one format the contract uses
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/

function makeAjv() {
  const ajv = new Ajv2020({ strict: true, allErrors: true, discriminator: true, formats: { 'date-time': DATE_TIME } })
  registerKeywords(ajv)
  for (const f of schemaFiles()) ajv.addSchema(readSchema(join(schemasDir, f)), f)
  return ajv
}

const exampleSchema: Record<string, string> = {
  'evaluate-request': 'evaluate-request',
  'evaluate-invalid': 'evaluate-response',
  'evaluate-valid-why': 'evaluate-response',
  'evaluate-request-multi': 'evaluate-request',
  'orders-evaluate-request': 'orders-evaluate-request',
  'orders-evaluate-valid': 'orders-evaluate-response',
  'orders-evaluate-incomplete': 'orders-evaluate-response',
  'evaluate-request-quantity': 'evaluate-request',
  'evaluate-request-alternatives': 'evaluate-request',
  'evaluate-request-texts': 'evaluate-request',
  'evaluate-valid-alternatives': 'evaluate-response',
  'catalog-document-texts': 'catalog-document',
  'catalog-document-number-condition': 'catalog-document',
  'evaluate-valid-priced': 'evaluate-response',
  'error-index-out-of-range': 'error-response',
  'quote-issue-request': 'quote-issue-request',
  'quote-issue-request-finished': 'quote-issue-request',
  'quote-issue-request-positions': 'quote-issue-request',
  'quote-issue-request-labels': 'quote-issue-request',
  'quote-issue-reply': 'quote-issue-reply',
  'quote-issue-reply-offer': 'quote-issue-reply',
  'quote-error-position': 'quote-error',
  'plan-usage': 'plan-usage',
  'organization-catalogs': 'organization-catalogs',
  'webhook-event': 'webhook-event',
  'quote-error': 'quote-error',
  'quote-error-approval': 'quote-error',
  'quote-error-key-reused': 'quote-error',
  'approval-request': 'approval-request',
  'approval-reply': 'approval-reply',
  'approval-detail': 'approval-detail',
  'quote-funnel': 'quote-funnel',
  'quote-parts': 'quote-parts',
  'quote-list-follow-up': 'quote-list',
  'webhook-event-approval-decided': 'webhook-event',
  'webhook-event-quote-opened': 'webhook-event',
  'deal-evaluation': 'deal-evaluation',
  'evaluate-valid-schedules': 'evaluate-response',
  'evaluate-valid-multi': 'evaluate-response',
  'evaluate-request-bom': 'evaluate-request',
  'evaluate-valid-bom': 'evaluate-response',
  'evaluate-valid-incomplete': 'evaluate-response',
  'evaluate-invalid-limit': 'evaluate-response',
  // feature 044: one request per answer
  'evaluate-request-fill-defaults': 'evaluate-request',
  'evaluate-valid-fill-defaults': 'evaluate-response',
  'evaluate-request-set-aside': 'evaluate-request',
  'evaluate-valid-refused': 'evaluate-response',
  'orders-evaluate-request-fill-defaults': 'orders-evaluate-request',
  'error-unsupported-version': 'error-response',
  'catalog-document': 'catalog-document',
  'current-pointer': 'current-pointer',
  'catalog-list': 'catalog-list',
  'asset-error': 'asset-error',
}

describe('schemas', () => {
  it('compile under strict ajv (draft 2020-12, discriminators)', () => {
    const ajv = makeAjv()
    for (const f of schemaFiles()) expect(ajv.getSchema(f), f).toBeTypeOf('function')
  })

  it('every example validates against its schema', () => {
    const ajv = makeAjv()
    for (const [example, schema] of Object.entries(exampleSchema)) {
      const validate = ajv.getSchema(`${schema}.schema.json`)!
      const ok = validate(readJson(join(examplesDir, `${example}.json`)))
      expect(ok, `${example}: ${JSON.stringify(validate.errors)}`).toBe(true)
    }
  })

  it('rejects wrong shapes', () => {
    const ajv = makeAjv()
    const response = ajv.getSchema('evaluate-response.schema.json')!
    const doc = ajv.getSchema('catalog-document.schema.json')!
    const invalid = readJson(join(examplesDir, 'evaluate-invalid.json')) as Record<string, unknown>
    const valid = readJson(join(examplesDir, 'evaluate-valid-why.json')) as Record<string, unknown>
    const catalog = readJson(join(examplesDir, 'catalog-document.json')) as {
      rules: Array<Record<string, unknown>>
      options: Array<{ ext: Record<string, unknown> }>
    }

    const bad: Array<[string, unknown]> = [
      ['unknown property', { ...valid, extra: 1 }],
      ['wrong status tag', { ...valid, status: 'maybe' }],
      ['can_finalize true on an invalid reply', { ...invalid, can_finalize: true }],
      ['violations field of the old contract', { ...invalid, violations: [1] }],
    ]
    for (const [name, value] of bad) expect(response(value), name).toBe(false)

    const multi = readJson(join(examplesDir, 'evaluate-valid-multi.json')) as Record<string, unknown>
    const limit = readJson(join(examplesDir, 'evaluate-invalid-limit.json')) as { conflicts: Array<Record<string, unknown>> }
    const conflict = (patch: Record<string, unknown>) => ({ ...limit, conflicts: [{ ...limit.conflicts[0], ...patch }] })
    const badMulti: Array<[string, unknown]> = [
      ['chosen pair of one element', { ...multi, chosen: [[2]] }],
      ['chosen option below zero', { ...multi, chosen: [[2, [-1]]] }],
      ['chosen option listed twice', { ...multi, chosen: [[2, [4, 4]]] }],
      ['chosen feature as a string', { ...multi, chosen: [['2', [4]]] }],
      ['finished feature listed twice', conflict({ finished: [2, 2] })],
      ['limits as a number', conflict({ limits: 2 })],
      ['unknown conflict field', conflict({ extra: [] })],
    ]
    for (const [name, value] of badMulti) expect(response(value), name).toBe(false)
    // a set with every member off has an empty domain list and an empty chosen list
    expect(response({ ...multi, domains: [[2, []]], chosen: [[2, []]] })).toBe(true)

    const request = ajv.getSchema('evaluate-request.schema.json')!
    const req = readJson(join(examplesDir, 'evaluate-request-multi.json')) as Record<string, unknown>
    const badRequests: Array<[string, unknown]> = [
      ['finished twice', { ...req, finished: [2, 2] }],
      ['finished negative', { ...req, finished: [-1] }],
      ['finished beyond a feature index', { ...req, finished: [65536] }],
      ['finished as an object', { ...req, finished: { 2: true } }],
      ['too many finished', { ...req, finished: Array.from({ length: 2049 }, (_, i) => i % 65536) }],
    ]
    for (const [name, value] of badRequests) expect(request(value), name).toBe(false)
    expect(request({ ...req, finished: [] })).toBe(true)

    const badRule = { ...catalog, rules: [{ ...catalog.rules[0], severity: 'fatal' }] }
    expect(doc(badRule), 'a severity a later release adds is tolerated (feature 027)').toBe(true)
    const badExt = structuredClone(catalog)
    badExt.options[0]!.ext = { nonamespace: 1 }
    expect(doc(badExt), 'ext key without namespace').toBe(false)
    const goodExt = structuredClone(catalog)
    goodExt.options[0]!.ext = { 'acme:lead-time-days': 14 }
    expect(doc(goodExt), 'namespaced ext key').toBe(true)
  })
})

describe('quote requests carry finished sets (feature 012)', () => {
  const ajv = makeAjv()
  const base = () => structuredClone(readJson(join(examplesDir, 'quote-issue-request.json'))) as any // eslint-disable-line @typescript-eslint/no-explicit-any

  it('accept an optional finished list in the issue and the approval request', () => {
    const issue = ajv.getSchema('quote-issue-request.schema.json')!
    const approval = ajv.getSchema('approval-request.schema.json')!
    const a = base()
    a.request.finished = [3, 5]
    expect(issue(a), JSON.stringify(issue.errors)).toBe(true)
    const b = structuredClone(readJson(join(examplesDir, 'approval-request.json'))) as any // eslint-disable-line @typescript-eslint/no-explicit-any
    b.request.finished = [3]
    expect(approval(b), JSON.stringify(approval.errors)).toBe(true)
    // the old examples are unchanged and still valid without it
    expect(issue(base())).toBe(true)
  })

  it('refuse a duplicate, a negative or non-integer index and a list that is too long', () => {
    const issue = ajv.getSchema('quote-issue-request.schema.json')!
    for (const bad of [[3, 3], [-1], [1.5], ['a'], Array.from({ length: 2049 }, (_, i) => i)]) {
      const a = base()
      a.request.finished = bad
      expect(issue(a), JSON.stringify(bad).slice(0, 40)).toBe(false)
    }
  })
})
