import { describe, expect, it } from 'vitest'
import catDocConditions from '../../api-types/examples/catalog-document-conditions.json' with { type: 'json' }
import catDocNumRules from '../../api-types/examples/catalog-document-number-rules.json' with { type: 'json' }
import catDocNumbers from '../../api-types/examples/catalog-document-numbers.json' with { type: 'json' }
import catDocTexts from '../../api-types/examples/catalog-document-texts.json' with { type: 'json' }
import catDocBasic from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import evalInvalidLimit from '../../api-types/examples/evaluate-invalid-limit.json' with { type: 'json' }
import evalInvalid from '../../api-types/examples/evaluate-invalid.json' with { type: 'json' }
import evalNumRule from '../../api-types/examples/evaluate-response-number-rule.json' with { type: 'json' }
import evalValidAlts from '../../api-types/examples/evaluate-valid-alternatives.json' with { type: 'json' }
import evalValidHidden from '../../api-types/examples/evaluate-valid-hidden.json' with { type: 'json' }
import evalValidMulti from '../../api-types/examples/evaluate-valid-multi.json' with { type: 'json' }
import evalValidSchedules from '../../api-types/examples/evaluate-valid-schedules.json' with { type: 'json' }
import evalValidWhy from '../../api-types/examples/evaluate-valid-why.json' with { type: 'json' }
import { Catalog } from '../src/catalog'
import { hydrateConfiguration } from '../src/hydrate'
import { Money } from '../src/money'

describe('Conformance corpus (T016)', () => {
  const basicCat = new Catalog(catDocBasic as any, 'rv-basic', 'http://127.0.0.1:8789')
  const numRulesCat = new Catalog(catDocNumRules as any, 'rv-num-rules', 'http://127.0.0.1:8789')
  const conditionsCat = new Catalog(catDocConditions as any, 'rv-conditions', 'http://127.0.0.1:8789')
  const numbersCat = new Catalog(catDocNumbers as any, 'rv-numbers', 'http://127.0.0.1:8789')
  const textsCat = new Catalog(catDocTexts as any, 'rv-texts', 'http://127.0.0.1:8789')

  it('hydrates evaluate-valid-why with reasons and money', () => {
    // Construct a catalog matching evaluate-valid-why indices
    const whyDoc = {
      ...catDocBasic,
      features: [
        ...catDocBasic.features,
        {
          idx: 3,
          code: 'wheels',
          name: 'Wheels',
          kind: 'single_choice',
          options: [9, 10, 11],
        },
      ],
      options: [
        ...catDocBasic.options,
        { idx: 8, code: 'opt8', name: 'Option 8' },
        { idx: 9, code: 'opt9', name: 'Option 9' },
        { idx: 10, code: 'opt10', name: 'Option 10' },
        { idx: 11, code: 'opt11', name: 'Option 11' },
      ],
    }
    const cat = new Catalog(whyDoc as any, '9f2c4e1ab07d3c58e61f0a2b4d7c9e13', 'http://127.0.0.1:8789')
    const config = hydrateConfiguration(cat, evalValidWhy as any)
    expect(config.status).toBe('valid')
    expect(config.complete).toBe(false)
    expect(config.canFinalize).toBe(false)
    expect(config.featureList.length).toBeGreaterThan(0)

    const opt10 = config.features['wheels']?.options['opt10']
    expect(opt10).toBeDefined()
    expect(opt10?.state).toBe('unavailable')
    expect(opt10?.reasons.length).toBeGreaterThan(0)
    expect(opt10?.reasons[0]?.kind).toBe('EXCLUDED_BY_SELECTION')
  })

  it('hydrates evaluate-response-number-rule with EXCLUDED_BY_NUMBER and byNumber', () => {
    const config = hydrateConfiguration(numRulesCat, evalNumRule as any)
    expect(config.status).toBe('valid')

    const unavailableOpts = config.featureList.flatMap((f) => f.optionList).filter((o) => o.state === 'unavailable')
    const numReason = unavailableOpts.flatMap((o) => o.reasons).find((r) => r.kind === 'EXCLUDED_BY_NUMBER')
    expect(numReason).toBeDefined()
    if (numReason && numReason.kind === 'EXCLUDED_BY_NUMBER') {
      expect(numReason.byNumber.length).toBeGreaterThan(0)
      expect(numReason.message.length).toBeGreaterThan(0)
    }
  })

  it('hydrates evaluate-valid-alternatives with alternatives map', () => {
    const config = hydrateConfiguration(basicCat, evalValidAlts as any)
    expect(config.status).toBe('valid')
    expect(Object.keys(config.alternatives).length).toBeGreaterThan(0)
  })

  it('hydrates evaluate-valid-hidden with hidden sets', () => {
    const config = hydrateConfiguration(conditionsCat, evalValidHidden as any)
    expect(config.status).toBe('valid')
    expect(config.hidden.features.length).toBeGreaterThan(0)
  })

  it('hydrates evaluate-valid-schedules with detailed tier/block schedule nodes', () => {
    const schedulesDoc = {
      ...catDocNumbers,
      price_lines: [
        ...(catDocNumbers.price_lines ?? []),
        { idx: 1, code: 'slab_line', name: 'Slab line', kind: 'slab', billing: 'one_time', period: null, tiers: [], ext: {} },
        { idx: 2, code: 'block_line', name: 'Block line', kind: 'block', billing: 'one_time', period: null, tiers: [], ext: {} },
      ],
    }
    const cat = new Catalog(schedulesDoc as any, 'rv-numbers', 'http://127.0.0.1:8789')
    const config = hydrateConfiguration(cat, evalValidSchedules as any)
    expect(config.status).toBe('valid')
    expect(config.price).not.toBeNull()
    expect(config.price?.total).toBeInstanceOf(Money)
    expect(config.price?.detail).toBeDefined()
    expect(config.price?.detail?.length).toBeGreaterThan(0)
  })

  it('hydrates evaluate-valid-multi with multiple choice sets', () => {
    const config = hydrateConfiguration(basicCat, evalValidMulti as any)
    expect(config.status).toBe('valid')
    const multiFeats = config.featureList.filter((f) => f.kind === 'multi_choice')
    expect(multiFeats.length).toBeGreaterThan(0)
  })

  it('hydrates evaluate-invalid and evaluate-invalid-limit with conflicts', () => {
    const config1 = hydrateConfiguration(basicCat, evalInvalid as any)
    expect(config1.status).toBe('invalid')
    expect(config1.conflicts.length).toBeGreaterThan(0)

    const config2 = hydrateConfiguration(basicCat, evalInvalidLimit as any)
    expect(config2.status).toBe('invalid')
    expect(config2.conflicts.length).toBeGreaterThan(0)
    expect(config2.conflicts[0]?.limits).toBeDefined()
  })
})
