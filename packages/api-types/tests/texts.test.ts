// Feature 019: free-text questions in the public contract (request, reply, errors, catalog document, quotes, shared char table).
import Ajv2020 from 'ajv/dist/2020.js'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { textIdx } from '../src'
import { parseCatalogDocument, parseEvaluateResponse } from './strict'
import { examplesDir, readJson, schemaFiles, schemasDir, readSchema, registerKeywords } from './load'

function validator(name: string) {
  const ajv = new Ajv2020({ strict: true, allErrors: true })
  registerKeywords(ajv)
  for (const f of schemaFiles()) ajv.addSchema(readSchema(join(schemasDir, f)), f)
  return ajv.getSchema(name)!
}
const clone = <T,>(x: unknown) => structuredClone(x) as T

describe('texts in the evaluation request', () => {
  const ok = validator('evaluate-request.schema.json')
  const base = () => readJson(join(examplesDir, 'evaluate-request-texts.json')) as Record<string, unknown>

  it('accepts the example and a request without texts', () => {
    const b = base()
    expect(ok(b), JSON.stringify(ok.errors)).toBe(true)
    const without = clone<Record<string, unknown>>(b)
    delete without['texts']
    expect(ok(without)).toBe(true)
  })

  it('refuses wrong shapes', () => {
    const b = base()
    for (const bad of [
      [[0]],
      [[0, 123]],
      [[16, 'x']],
      [[-1, 'x']],
      [[0, 'x'.repeat(501)]],
      'x',
      Array.from({ length: 17 }, (_, i) => [i % 16, 'x']),
    ]) {
      expect(ok({ ...b, texts: bad }), JSON.stringify(bad)).toBe(false)
    }
  })

  it('brands TextIdx in0..15', () => {
    expect(textIdx(0)).toBe(0)
    expect(textIdx(15)).toBe(15)
    expect(() => textIdx(-1)).toThrow(RangeError)
    expect(() => textIdx(16)).toThrow(RangeError)
  })
})

describe('texts in the evaluation response and errors', () => {
  it('accepts effective texts, missing_texts and hidden.texts on ValidReply', () => {
    const base = readJson(join(examplesDir, 'evaluate-valid-why.json')) as Record<string, unknown>
    const withTexts = {
      ...base,
      texts: [[0, 'OSNOVA 2026']],
      missing_texts: [1],
      hidden: { features: [], numbers: [], texts: [2] },
    }
    const parsed = parseEvaluateResponse(withTexts)
    expect(parsed.ok, parsed.ok ? '' : parsed.issues.join()).toBe(true)
  })

  it('lists TEXT_TOO_LONG, TEXT_INVALID, and rejects INCOMPLETE_CONFIGURATION on evaluation error', () => {
    const ok = validator('error-response.schema.json')
    for (const e of ['TEXT_TOO_LONG', 'TEXT_INVALID']) {
      expect(ok({ error: e, field: 'texts[0]' }), e).toBe(true)
    }
    expect(ok({ error: 'INCOMPLETE_CONFIGURATION', missing_features: [], missing_texts: [0], truncated: false })).toBe(false)
  })
})

describe('texts in the catalog document', () => {
  it('are accepted, optional, and closed', () => {
    const doc = readJson(join(examplesDir, 'catalog-document-texts.json')) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    const parsed = parseCatalogDocument(doc)
    expect(parsed.ok, parsed.ok ? '' : parsed.issues.join()).toBe(true)
    const without = clone<Record<string, any>>(doc) // eslint-disable-line @typescript-eslint/no-explicit-any
    delete without['texts']
    without['layout'].steps[0].sections[0].groups[0].features = without['layout'].steps[0].sections[0].groups[0].features.filter((p: any) => p.text_idx === undefined) // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(parseCatalogDocument(without).ok).toBe(true)
    for (const mutate of [
      (d: any) => (d.texts[0].max_length = 0), // eslint-disable-line @typescript-eslint/no-explicit-any
      (d: any) => (d.texts[0].max_length = 501), // eslint-disable-line @typescript-eslint/no-explicit-any
      (d: any) => (d.texts[0].idx = 16), // eslint-disable-line @typescript-eslint/no-explicit-any
      (d: any) => (d.texts[0].extra = 1), // eslint-disable-line @typescript-eslint/no-explicit-any
    ]) {
      const d = clone<Record<string, unknown>>(doc)
      mutate(d)
      expect(parseCatalogDocument(d).ok).toBe(false)
    }
  })
})

describe('texts in the quote requests', () => {
  for (const name of ['quote-issue-request.schema.json', 'approval-request.schema.json']) {
    it(`${name} carries them and refuses a malformed list`, () => {
      const ok = validator(name)
      const ex = readJson(join(examplesDir, name.startsWith('quote') ? 'quote-issue-request.json' : 'approval-request.json')) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
      const good = clone<Record<string, any>>(ex) // eslint-disable-line @typescript-eslint/no-explicit-any
      good['request'].texts = [[0, 'OSNOVA 2026']]
      expect(ok(good), JSON.stringify(ok.errors)).toBe(true)
      const bad = clone<Record<string, any>>(ex) // eslint-disable-line @typescript-eslint/no-explicit-any
      bad['request'].texts = [[16, 'x']]
      expect(ok(bad)).toBe(false)
    })
  }
})
