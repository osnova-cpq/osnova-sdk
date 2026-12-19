// Features 009, 030, 087: the visuals section of the catalog document (media library and combination views) and the resolver's output are closed, typed contracts, and the
// Rust crate that produces them (packages/visual-manifest) agrees with the schemas on all of its conformance cases.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseCatalogDocument, parseVisualResolution } from './strict'
import { examplesDir, readJson, root } from './load'

const conformance = JSON.parse(readFileSync(join(root, '..', 'visual-manifest', 'tests', 'conformance.json'), 'utf8')) as {
  resolve: { name: string; visuals: unknown; expected: unknown }[]
}

describe('the visuals section', () => {
  it('is accepted in the example document and the resolver example', () => {
    const doc = parseCatalogDocument(readJson(join(examplesDir, 'catalog-document-visuals.json')))
    expect(doc.ok, doc.ok ? '' : doc.issues.join()).toBe(true)
    const res = parseVisualResolution(readJson(join(examplesDir, 'visual-resolution.json')))
    expect(res.ok, res.ok ? '' : res.issues.join()).toBe(true)
  })

  it('is optional: the document without it is still valid', () => {
    expect(parseCatalogDocument(readJson(join(examplesDir, 'catalog-document.json'))).ok).toBe(true)
  })

  it('is closed: an extra property or a bad fingerprint is refused', () => {
    const base = readJson(join(examplesDir, 'catalog-document-visuals.json')) as any // eslint-disable-line @typescript-eslint/no-explicit-any
    const bad = (mutate: (v: any) => void) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const d = structuredClone(base)
      mutate(d.visuals)
      return parseCatalogDocument(d).ok
    }
    expect(bad((v) => (v.combination_views[0].extra = true))).toBe(false)
    expect(bad((v) => (v.combination_views[0].on_quote = 'yes'))).toBe(false)
    expect(bad((v) => (v.media[0].sha256 = 'ABC'))).toBe(false)
    expect(bad(() => undefined)).toBe(true)
  })

  it('accepts the optional alt_template and allow_blank of a combination view and alt on a resolved one', () => {
    const doc = readJson(join(examplesDir, 'catalog-document-visuals.json')) as any // eslint-disable-line @typescript-eslint/no-explicit-any
    doc.visuals.combination_views[0].alt_template = 'Side view: {frame}'
    doc.visuals.combination_views[0].allow_blank = true
    expect(parseCatalogDocument(doc).ok).toBe(true)

    const tooLong = structuredClone(doc)
    tooLong.visuals.combination_views[0].alt_template = 'a'.repeat(251)
    expect(parseCatalogDocument(tooLong).ok).toBe(false)

    const res = readJson(join(examplesDir, 'visual-resolution.json')) as any // eslint-disable-line @typescript-eslint/no-explicit-any
    res.combination_views[0].alt = 'Side view: Wall-mounted'
    expect(parseVisualResolution(res).ok).toBe(true)
  })

  it('refuses the layered members of the earlier schema', () => {
    const doc = readJson(join(examplesDir, 'catalog-document-visuals.json')) as any // eslint-disable-line @typescript-eslint/no-explicit-any
    doc.visuals.schema = 1
    expect(parseCatalogDocument(doc).ok).toBe(false)
  })
})

describe('the Rust resolver and the schemas', () => {
  it('every manifest of the conformance table is a valid visuals section and every resolution a valid VisualResolution', () => {
    expect(conformance.resolve.length).toBeGreaterThanOrEqual(10)
    const base = readJson(join(examplesDir, 'catalog-document.json')) as Record<string, unknown>
    for (const c of conformance.resolve) {
      const doc = parseCatalogDocument({ ...base, visuals: c.visuals })
      expect(doc.ok, `${c.name}: ${doc.ok ? '' : doc.issues.join()}`).toBe(true)
      const res = parseVisualResolution(c.expected)
      expect(res.ok, `${c.name}: ${res.ok ? '' : res.issues.join()}`).toBe(true)
    }
  })
})
