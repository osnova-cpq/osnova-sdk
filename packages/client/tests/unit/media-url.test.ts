import { describe, expect, it } from 'vitest'
import sampleDoc from '../../../api-types/examples/catalog-document.json' with { type: 'json' }
import type { CatalogDocument } from '@osnova-cpq/api-types'
import { Catalog } from '../../src/catalog'

describe('Catalog.mediaUrl (T018)', () => {
  it('returns ours URL, external ref, unknown fallback, and undefined for out-of-range', () => {
    const sha = 'a'.repeat(64)
    const doc = {
      ...sampleDoc,
      visuals: {
        schema: 1,
        assets: [],
        palette: [],
        views: [],
        bindings: [],
        media: [
          { kind: 'ours', sha256: sha, format: 'jpeg', bytes: 1024, alt: 'Oak' },
          { kind: 'external', ref: 'https://cdn.example.com/ext.jpg', alt: 'External' },
          { kind: 'future_kind' },
        ],
      },
    } as unknown as CatalogDocument

    const catalog = new Catalog(doc, 'rv-1', 'https://assets.example.com')

    expect(catalog.mediaUrl(0)).toEqual({
      kind: 'ours',
      url: `https://assets.example.com/v1/assets/${sha}`,
      sha256: sha,
      format: 'jpeg',
      alt: 'Oak',
    })
    expect(catalog.mediaUrl(1)).toEqual({
      kind: 'external',
      ref: 'https://cdn.example.com/ext.jpg',
      alt: 'External',
    })
    expect(catalog.mediaUrl(2)).toEqual({ kind: 'unknown' })
    expect(catalog.mediaUrl(99)).toBeUndefined()
  })
})
