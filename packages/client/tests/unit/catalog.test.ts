import { describe, expect, it, vi } from 'vitest'
import sampleDoc from '../../../api-types/examples/catalog-document.json' with { type: 'json' }
import { Catalog, CatalogManager } from '../../src/catalog'
import { Transport } from '../../src/transport'

describe('Catalog and CatalogManager (T012)', () => {
  it('resolves pointer and caches document by version', async () => {
    const mockTransport = {
      get: vi.fn().mockResolvedValue({
        v: 1,
        catalog_id: 'c0000000-0000-0000-0000-000000000001',
        version: 'rv-123',
        published_at: '2026-11-10T00:00:00Z',
      }),
      getCatalogWithEtag: vi.fn().mockResolvedValue({
        notModified: false,
        data: sampleDoc,
        etag: '"etag-rv-123"',
      }),
    } as unknown as Transport

    const manager = new CatalogManager(mockTransport, 'http://127.0.0.1:8789')

    // First load
    const catalog1 = await manager.get('c0000000-0000-0000-0000-000000000001')
    expect(catalog1.version).toBe('rv-123')
    expect(mockTransport.get).toHaveBeenCalledWith('/v1/catalog/current/c0000000-0000-0000-0000-000000000001', undefined)
    expect(mockTransport.getCatalogWithEtag).toHaveBeenCalledWith('/v1/catalog/rv-123', undefined, undefined)

    // Second load with same version uses cache
    const catalog2 = await manager.get('rv-123')
    expect(catalog2.document).toBe(catalog1.document)
    expect(await manager.get('rv-123')).toBe(catalog2)
    expect(mockTransport.getCatalogWithEtag).toHaveBeenCalledTimes(1)
  })

  it('provides O(1) indexed lookups by code and index', () => {
    const catalog = new Catalog(sampleDoc as any, 'rv-123', 'http://127.0.0.1:8789')

    // Features and options
    const firstFeature = sampleDoc.features[0]!
    expect(firstFeature).toBeDefined()
    const feat = catalog.feature(firstFeature.code)
    expect(feat).toBeDefined()
    expect(feat?.code).toBe(firstFeature.code)
    expect(catalog.featureByIdx(feat!.idx)?.code).toBe(firstFeature.code)

    const firstOpt = sampleDoc.options[0]!
    const opt = catalog.option(firstFeature.code, firstOpt.code)
    expect(opt).toBeDefined()
    expect(opt?.code).toBe(firstOpt.code)

    // Currencies
    const cur = catalog.currency('EUR')
    expect(cur.decimals).toBe(2)

    // Price lines
    if (sampleDoc.price_lines.length > 0) {
      const pl = sampleDoc.price_lines[0]!
      expect(catalog.priceLine(pl.code)?.code).toBe(pl.code)
    }
  })

  it('builds asset URLs and verifies SHA-256 fingerprints', async () => {
    const catalog = new Catalog(sampleDoc as any, 'rv-123', 'http://127.0.0.1:8789')

    const assetUrl = catalog.assetUrl({
      sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      bytes: 0,
      kind: 'png',
      alt: 'test alt',
    })
    expect(assetUrl).toBe('http://127.0.0.1:8789/v1/assets/e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')

    // Web Crypto SHA-256 verification (empty bytes)
    const emptyBytes = new Uint8Array(0)
    const valid = await catalog.verifyAsset(emptyBytes, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(valid).toBe(true)

    const invalid = await catalog.verifyAsset(new Uint8Array([1, 2, 3]), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(invalid).toBe(false)
  })
})
