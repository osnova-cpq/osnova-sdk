// Feature 015a: number questions in the public contract (request, reply, errors, catalog document, quotes).
import Ajv2020 from 'ajv/dist/2020.js'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseCatalogDocument } from './strict'
import { examplesDir, readJson, schemaFiles, schemasDir, readSchema, registerKeywords } from './load'

function validator(name: string) {
  const ajv = new Ajv2020({ strict: true, allErrors: true })
  registerKeywords(ajv)
  for (const f of schemaFiles()) ajv.addSchema(readSchema(join(schemasDir, f)), f)
  return ajv.getSchema(name)!
}
const clone = <T,>(x: unknown) => structuredClone(x) as T

describe('numbers in the evaluation request', () => {
  const ok = validator('evaluate-request.schema.json')
  const base = readJson(join(examplesDir, 'evaluate-request-numbers.json')) as Record<string, unknown>
  it('accepts the example and a request without numbers', () => {
    expect(ok(base)).toBe(true)
    const without = clone<Record<string, unknown>>(base)
    delete without['numbers']
    expect(ok(without)).toBe(true)
  })
  it('refuses wrong shapes', () => {
    for (const bad of [[[0]], [[0, 1.5]], [[64, 1]], [[-1, 1]], [[0, 'x']], 'x', Array.from({ length: 65 }, (_, i) => [i % 64, 1])]) {
      expect(ok({ ...base, numbers: bad }), JSON.stringify(bad)).toBe(false)
    }
  })
})

describe('numbers in the catalog document', () => {
  it('are accepted, optional, and closed', () => {
    const doc = readJson(join(examplesDir, 'catalog-document-numbers.json')) as any // eslint-disable-line @typescript-eslint/no-explicit-any
    const parsed = parseCatalogDocument(doc)
    expect(parsed.ok, parsed.ok ? '' : parsed.issues.join()).toBe(true)
    const without = clone<any>(doc) // eslint-disable-line @typescript-eslint/no-explicit-any
    delete without['numbers']
    without.layout.steps[1].sections[0].groups[0].features = without.layout.steps[1].sections[0].groups[0].features.filter((p: any) => p.number_idx === undefined) // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(parseCatalogDocument(without).ok).toBe(true)
    for (const mutate of [
      (d: any) => (d.numbers[0].step = 0), // eslint-disable-line @typescript-eslint/no-explicit-any
      (d: any) => (d.numbers[0].scale = 10), // eslint-disable-line @typescript-eslint/no-explicit-any
      (d: any) => (d.numbers[0].extra = 1), // eslint-disable-line @typescript-eslint/no-explicit-any
      (d: any) => (d.numbers[0].idx = 64), // eslint-disable-line @typescript-eslint/no-explicit-any
    ]) {
      const d = clone<Record<string, unknown>>(doc)
      mutate(d)
      expect(parseCatalogDocument(d).ok).toBe(false)
    }
  })
})

describe('numbers in the quote requests', () => {
  for (const name of ['quote-issue-request.schema.json', 'approval-request.schema.json']) {
    it(`${name} carries them and refuses a malformed list`, () => {
      const ok = validator(name)
      const ex = readJson(join(examplesDir, name.startsWith('quote') ? 'quote-issue-request.json' : 'approval-request.json')) as any // eslint-disable-line @typescript-eslint/no-explicit-any
      const good = clone<any>(ex) // eslint-disable-line @typescript-eslint/no-explicit-any
      good.request.numbers = [[0, 250]]
      expect(ok(good), JSON.stringify(ok.errors)).toBe(true)
      const bad = clone<any>(ex) // eslint-disable-line @typescript-eslint/no-explicit-any
      bad.request.numbers = [[0, 1.5]]
      expect(ok(bad)).toBe(false)
    })
  }
})

describe('errors', () => {
  it('lists the number codes and rejects INCOMPLETE_CONFIGURATION on evaluation error', () => {
    const ok = validator('error-response.schema.json')
    for (const e of ['NUMBER_OUT_OF_RANGE', 'NUMBER_OFF_STEP']) expect(ok({ error: e, field: 'numbers[0]' }), e).toBe(true)
    expect(ok({ error: 'INCOMPLETE_CONFIGURATION', missing_features: [], missing_numbers: [0], truncated: false })).toBe(false)
  })
})

describe('dates, times and today (feature 015b)', () => {
  const ok = validator('evaluate-request.schema.json')
  const base = readJson(join(examplesDir, 'evaluate-request-numbers.json')) as Record<string, unknown>
  it('accepts today as a whole day count and refuses anything else', () => {
    expect(ok(base)).toBe(true)
    for (const bad of [-1, 2932897, 1.5, '20400', null]) expect(ok({ ...base, today: bad }), String(bad)).toBe(false)
    const without = clone<Record<string, unknown>>(base)
    delete without['today']
    expect(ok(without)).toBe(true)
  })
  it('knows the date and time displays and the relative flag in the catalog document', () => {
    const doc = readJson(join(examplesDir, 'catalog-document-numbers.json')) as any // eslint-disable-line @typescript-eslint/no-explicit-any
    const parsed = parseCatalogDocument(doc)
    expect(parsed.ok, parsed.ok ? '' : parsed.issues.join()).toBe(true)
    const bad = clone<any>(doc) // eslint-disable-line @typescript-eslint/no-explicit-any
    bad.numbers[2].display = 'datetime'
    expect(parseCatalogDocument(bad).ok).toBe(true) // an unknown display is tolerated (feature 027)
    const noFlag = clone<any>(doc) // eslint-disable-line @typescript-eslint/no-explicit-any
    delete noFlag.numbers[2].relative
    expect(parseCatalogDocument(noFlag).ok).toBe(false)
  })
  it('lists TODAY_REQUIRED', () => {
    expect(validator('error-response.schema.json')({ error: 'TODAY_REQUIRED', field: 'today' })).toBe(true)
  })
})
