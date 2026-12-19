// Feature 017: conditional questions in the catalog document and the hidden set in the evaluation reply.
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseCatalogDocument, parseEvaluateResponse } from './strict'
import { examplesDir, readJson } from './load'

const doc = () => structuredClone(readJson(join(examplesDir, 'catalog-document-conditions.json'))) as any // eslint-disable-line @typescript-eslint/no-explicit-any

describe('conditional questions in the catalog document', () => {
  it('accepts a condition on a feature and on a number question', () => {
    expect(parseCatalogDocument(doc()).ok).toBe(true)
  })
  it('refuses a condition that is not shaped as a trigger and options', () => {
    for (const bad of [{ feature_idx: 0 }, { options: [1] }, { feature_idx: 0, options: [] }, { feature_idx: 0, options: [1, 1] }, { feature_idx: -1, options: [1] }, { any_of: [[1]] }]) {
      const d = doc()
      d.numbers[3].visible_when = bad
      expect(parseCatalogDocument(d).ok, JSON.stringify(bad)).toBe(false)
    }
  })
  it('accepts a number-triggered condition on a feature or a number', () => {
    const d = doc()
    d.features[1].visible_when = { number_idx: 0, range: [200, 400] }
    expect(parseCatalogDocument(d).ok).toBe(true)
    d.numbers[3].visible_when = { number_idx: 1, range: [1, 14], relative: true }
    expect(parseCatalogDocument(d).ok).toBe(true)
  })
  it('refuses malformed number-triggered conditions', () => {
    for (const bad of [
      { number_idx: -1, range: [200, 400] },
      { number_idx: 0, range: [200] },
      { number_idx: 0, range: [200, 400, 600] },
      { number_idx: 0, range: ['200', '400'] },
      { number_idx: 0, range: [200, 400], relative: 'true' },
      { number_idx: 0 },
      { range: [200, 400] },
    ]) {
      const d = doc()
      d.features[1].visible_when = bad
      expect(parseCatalogDocument(d).ok, JSON.stringify(bad)).toBe(false)
    }
  })
  it('a document without conditions stays valid (absent on numbers, null on features)', () => {
    const d = doc()
    delete d.numbers[3].visible_when
    d.features[1].visible_when = null
    expect(parseCatalogDocument(d).ok).toBe(true)
  })
})

describe('the hidden set in the evaluation reply', () => {
  it('is accepted with features and numbers', () => {
    expect(parseEvaluateResponse(readJson(join(examplesDir, 'evaluate-valid-hidden.json'))).ok).toBe(true)
  })
  it('refuses a malformed hidden member', () => {
    for (const bad of [{ features: [1] }, { features: [-1], numbers: [] }, { features: [], numbers: [99] }]) {
      const r = readJson(join(examplesDir, 'evaluate-valid-hidden.json')) as Record<string, unknown>
      expect(parseEvaluateResponse({ ...r, hidden: bad }).ok, JSON.stringify(bad)).toBe(false)
    }
  })
})
