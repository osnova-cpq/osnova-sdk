// Feature 038: shown formula values are hydrated by code from the engine's integers, formatted without arithmetic (rule 107).
import { describe, expect, it } from 'vitest'
import sampleDoc from '../../../api-types/examples/catalog-document.json' with { type: 'json' }
import { Catalog } from '../../src/catalog'
import { ContractError } from '../../src/errors'
import { hydrateConfiguration } from '../../src/hydrate'

const doc = {
  ...(sampleDoc as any),
  formulas: [
    { idx: 0, code: 'area', name: 'Area', unit: 'm²', scale: 2 },
    { idx: 3, code: 'panels', name: 'Panels', scale: 0 },
  ],
}

function reply(values?: [number, number][]) {
  return {
    v: 1,
    ruleset_version: 'rv-123',
    status: 'valid',
    complete: false,
    can_finalize: false,
    domains: [],
    defaults_applied: [],
    notices: { entries: [], truncated: false },
    nested: [],
    ...(values ? { values } : {}),
  } as any
}

describe('shown values', () => {
  const catalog = new Catalog(doc, 'rv-123', 'http://127.0.0.1:8789')

  it('are keyed by code with the unit and the scaled value', () => {
    const c = hydrateConfiguration(catalog, reply([[0, 240], [3, 7]]))
    expect(c.values['area']).toEqual({ code: 'area', name: 'Area', unit: 'm²', scale: 2, value: 240, formatted: '2.40 m²' })
    expect(c.values['panels']?.formatted).toBe('7')
  })

  it('are empty when the reply has none', () => {
    expect(hydrateConfiguration(catalog, reply()).values).toEqual({})
  })

  it('refuse an index the catalog does not know', () => {
    expect(() => hydrateConfiguration(catalog, reply([[9, 1]]))).toThrow(ContractError)
  })
})
