import { describe, expect, it } from 'vitest'
import sampleDoc from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import { checkCatalogTypes } from '../src/check'
import { generateCatalogTypes } from '../src/typegen'

describe('CLI check (T032)', () => {
  it('returns inSync: true when file content matches generated types', () => {
    const generated = generateCatalogTypes(sampleDoc as any)
    const result = checkCatalogTypes(sampleDoc as any, generated)
    expect(result.inSync).toBe(true)
    expect(result.diff).toBeUndefined()
  })

  it('returns inSync: false and diff when file content differs', () => {
    const outdated = '// Outdated types file'
    const result = checkCatalogTypes(sampleDoc as any, outdated)
    expect(result.inSync).toBe(false)
    expect(result.diff).toBeDefined()
    expect(result.diff).toContain('Outdated')
  })
})
