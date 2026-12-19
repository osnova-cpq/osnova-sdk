// Feature 018: an option picture in the catalog document is a fingerprint (sha256, bytes, kind, alt); the address form of
// documents published before it is refused (v1.0 cleanup, no older documents to read).
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseCatalogDocument } from './strict'
import { examplesDir, readJson } from './load'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const doc = () => structuredClone(readJson(join(examplesDir, 'catalog-document-images.json'))) as any

describe('option pictures in the catalog document', () => {
  it('accepts every kind and a picture shared by two options', () => {
    const r = parseCatalogDocument(doc())
    expect(r.ok, r.ok ? '' : r.issues.join()).toBe(true)
    const kinds = new Set(doc().options.map((o: { image: { kind?: string } | null }) => o.image?.kind))
    for (const k of ['png', 'jpeg', 'webp', 'svg']) expect(kinds.has(k)).toBe(true)
    expect(doc().options[1].image.sha256).toBe(doc().options[4].image.sha256)
  })

  it('still accepts the documents published before the feature', () => {
    expect(parseCatalogDocument(readJson(join(examplesDir, 'catalog-document.json'))).ok).toBe(true)
  })

  const bad: [string, (img: any) => void][] = [
    ['a fingerprint in capitals', (i) => (i.sha256 = 'A'.repeat(64))],
    ['a short fingerprint', (i) => (i.sha256 = 'a'.repeat(63))],
    ['no description', (i) => delete i.alt],
    ['a description over 300 characters', (i) => (i.alt = 'x'.repeat(301))],
    ['no size', (i) => delete i.bytes],
    ['a size of zero', (i) => (i.bytes = 0)],
    ['a negative size', (i) => (i.bytes = -1)],
    ['an extra member', (i) => (i.extra = 1)],
    ['an address beside the fingerprint', (i) => (i.url = 'https://x.example/a.png')],
  ]
  it('tolerates a kind it does not know (feature 027: the list is open)', () => {
    const d = doc()
    d.options[0].image.kind = 'gif'
    expect(parseCatalogDocument(d).ok).toBe(true)
  })

  for (const [name, change] of bad) {
    it(`refuses ${name}`, () => {
      const d = doc()
      change(d.options[0].image)
      expect(parseCatalogDocument(d).ok).toBe(false)
    })
  }

  it('refuses the address form of documents published before feature 018', () => {
    const d = doc()
    d.options[5].image = { url: 'https://cdn.example.com/strap.jpg', alt: 'A strap' }
    expect(parseCatalogDocument(d).ok).toBe(false)
  })
})
