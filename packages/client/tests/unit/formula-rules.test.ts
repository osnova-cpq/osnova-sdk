// Feature 038: conflicts, reasons and notices of a rule over formulas carry that rule's message from the catalog document.
import { describe, expect, it } from 'vitest'
import sampleDoc from '../../../api-types/examples/catalog-document.json' with { type: 'json' }
import { Catalog } from '../../src/catalog'
import { hydrateConfiguration } from '../../src/hydrate'

// formula rule indexes follow the option and number rules of the document
const doc = {
  ...(sampleDoc as any),
  formula_rules: [
    { idx: 90, kind: 'assert', severity: 'warning', message: 'A sash this wide needs a third hinge.' },
    { idx: 91, kind: 'assert', severity: 'error', message: 'The glass area is too large.' },
  ],
}
const catalog = new Catalog(doc, 'rv-123', 'http://127.0.0.1:8789')
const base = { v: 1, ruleset_version: 'rv-123' }

function valid(extra: Record<string, unknown>) {
  return {
    ...base,
    status: 'valid',
    complete: false,
    can_finalize: false,
    domains: [[0, [0]]],
    defaults_applied: [],
    notices: { entries: [], truncated: false },
    nested: [],
    ...extra,
  } as any
}

const entry = (reason: string, rule: number | null) => ({ feature: 0, option: 1, reason, by_feature: 0, by_option: null, rule })

describe('rules over formulas', () => {
  it('give a notice its message', () => {
    const c = hydrateConfiguration(catalog, valid({ notices: { entries: [{ rule: 90, severity: 'warning' }], truncated: false } }))
    expect(c.notices).toEqual([{ ruleIdx: 90, severity: 'warning', message: 'A sash this wide needs a third hinge.' }])
  })

  it('give a conflict its message', () => {
    const c = hydrateConfiguration(catalog, {
      ...base,
      status: 'invalid',
      conflicts: [{ selections: [], rules: [91], empty_feature: 0, truncated: false }],
    } as any)
    expect(c.conflicts[0]?.rules).toEqual([{ idx: 91, message: 'The glass area is too large.' }])
  })

  it.each(['EXCLUDED_BY_FORMULA', 'REQUIRED_BY_FORMULA'])('explain %s with the message, in reasons and alternatives', (kind) => {
    const c = hydrateConfiguration(
      catalog,
      valid({
        why: { entries: [entry(kind, 91)], truncated: false },
        alternatives: [{ feature: 0, domain: [0], entries: [entry(kind, 91)] }],
      }),
    )
    const feature = c.featureList[0]!
    const option = catalog.optionByIdx(1)!.code
    const expected = { kind, byFeature: feature.code, byOption: null, message: 'The glass area is too large.' }
    expect(feature.options[option]?.reasons).toEqual([expected])
    expect(c.alternatives[feature.code]?.reasons[option]).toEqual([expected])
  })

  it('fall back to a general sentence without a known rule', () => {
    const c = hydrateConfiguration(catalog, valid({ why: { entries: [entry('EXCLUDED_BY_FORMULA', null)], truncated: false } }))
    expect(c.featureList[0]?.options[catalog.optionByIdx(1)!.code]?.reasons[0]?.message).toBe('Not available with your answers.')
  })
})
