// Feature 013: the layout section of the catalog document is an optional, closed, typed contract.
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseCatalogDocument } from './strict'
import { examplesDir, readJson } from './load'

const base = () => structuredClone(readJson(join(examplesDir, 'catalog-document-layout.json'))) as any // eslint-disable-line @typescript-eslint/no-explicit-any
const ok = (mutate: (d: any) => void) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const d = base()
  mutate(d)
  return parseCatalogDocument(d).ok
}

describe('the layout section', () => {
  it('is accepted in the example document', () => {
    const r = parseCatalogDocument(base())
    expect(r.ok, r.ok ? '' : r.issues.join()).toBe(true)
  })

  it('is optional: the document without it is still valid', () => {
    expect(parseCatalogDocument(readJson(join(examplesDir, 'catalog-document.json'))).ok).toBe(true)
    expect(ok((d) => delete d.layout)).toBe(true)
  })

  it('is closed and bounded (documented members only, see strict.ts)', () => {
    expect(ok((d) => (d.layout.steps = []))).toBe(false)
    expect(ok((d) => (d.layout.extra = 1))).toBe(false)
    expect(ok((d) => (d.layout.steps[0].extra = 1))).toBe(false)
    expect(ok((d) => (d.layout.steps[0].title = ''))).toBe(false)
    expect(ok((d) => (d.layout.steps[0].title = 'x'.repeat(81)))).toBe(false)
    expect(ok((d) => (d.layout.steps[0].help = 'x'.repeat(501)))).toBe(false)
    expect(ok((d) => (d.layout.steps[0].id = 'Not Valid'))).toBe(false)
    expect(ok((d) => (d.layout.steps[0].sections = []))).toBe(false)
    expect(ok((d) => (d.layout.steps[0].sections[0].groups[0].features = []))).toBe(false)
  })

  it('names controls from an open list: an unknown control is tolerated', () => {
    expect(ok((d) => (d.layout.steps[0].sections[0].groups[0].features[0].control = 'dropdown'))).toBe(true)
    expect(ok((d) => (d.layout.steps[0].sections[0].groups[0].features[0].control = 'slider'))).toBe(true)
  })
})
