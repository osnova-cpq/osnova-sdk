// Feature 043: a reply under a dealer price list carries `price.recommended`; the SDK hydrates it as Money and computes nothing. A reply
// without it (every caller without a list) hydrates exactly as before.
import { describe, expect, it } from 'vitest'
import type { EvaluateResponse } from '@osnova-cpq/api-types'
import sampleDoc from '../../../api-types/examples/catalog-document.json' with { type: 'json' }
import { Catalog } from '../../src/catalog'
import { hydrateConfiguration } from '../../src/hydrate'

const reply = (recommended?: { total: number; lines: [number, number][] }): EvaluateResponse =>
  ({
    v: 1,
    ruleset_version: 'rv-123',
    status: 'valid',
    complete: true,
    can_finalize: true,
    domains: [[0, [0]], [1, [2]]],
    chosen: [[0, [0]], [1, [2]]],
    defaults_applied: [],
    notices: { entries: [], truncated: false },
    nested: [],
    price: { currency: 'EUR', total: 100000, lines: [[0, 100000]], recurring: [], ...(recommended ? { recommended } : {}) },
    hidden: { features: [], numbers: [] },
  }) as any

describe('the recommended price (feature 043)', () => {
  const catalog = new Catalog(sampleDoc as any, 'rv-123', 'http://127.0.0.1:8789')
  const selections: [any, any][] = [[0, 0], [1, 2]]

  it('hydrates the dealer net price and the recommended price as Money', () => {
    const c = hydrateConfiguration(catalog, reply({ total: 125000, lines: [[0, 125000]] }), selections)
    expect(c.price?.total.amountMinor).toBe(100000n)
    expect(c.price?.recommended?.total.amountMinor).toBe(125000n)
    expect(c.price?.recommended?.total.formatted).toBe('1,250.00')
    expect(c.price?.recommended?.lines[0]?.amount.amountMinor).toBe(125000n)
  })

  it('has no recommended price without a dealer list', () => {
    const c = hydrateConfiguration(catalog, reply(), selections)
    expect(c.price?.recommended).toBeUndefined()
    expect('recommended' in (c.price ?? {})).toBe(false)
  })
})
