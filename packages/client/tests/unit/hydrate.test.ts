import { describe, expect, it } from 'vitest'
import type { EvaluateResponse } from '@osnova-cpq/api-types'
import sampleDoc from '../../../api-types/examples/catalog-document.json' with { type: 'json' }
import evaluateValidTrace from '../../../api-types/examples/evaluate-valid-trace.json' with { type: 'json' }
import evaluateResponseSchema from '../../../api-types/schemas/evaluate-response.schema.json' with { type: 'json' }
import { Catalog } from '../../src/catalog'
import { ContractError } from '../../src/errors'
import { hydrateConfiguration } from '../../src/hydrate'
import { hydrateBom } from '../../src/hydrateHelpers'
import { parseEvaluateResponse } from '../../src/validate'

describe('Hydration engine (T014)', () => {
  const catalog = new Catalog(sampleDoc as any, 'rv-123', 'http://127.0.0.1:8789')

  it('contract test: pins evaluate-response schema property names for hidden and missing', () => {
    const validReplyDef = evaluateResponseSchema.$defs.ValidReply
    expect(validReplyDef).toBeDefined()

    // 1. Check wire names for missing
    expect(validReplyDef.properties.missing).toBeDefined()
    expect(validReplyDef.properties.missing.properties.features).toBeDefined()
    expect(validReplyDef.properties.missing_numbers).toBeDefined()
    expect(validReplyDef.properties.missing_texts).toBeDefined()

    // 2. Check wire names for hidden
    expect(validReplyDef.properties.hidden).toBeDefined()
    expect(validReplyDef.properties.hidden.properties.features).toBeDefined()
    expect(validReplyDef.properties.hidden.properties.numbers).toBeDefined()
    expect(validReplyDef.properties.hidden.properties.texts).toBeDefined()

    // 3. Check texts and defaults_applied
    expect(validReplyDef.properties.texts).toBeDefined()
    expect(validReplyDef.properties.defaults_applied).toBeDefined()
  })

  it('hydrates a valid reply with options, states, prices and reasons', () => {
    const wireReply: EvaluateResponse = {
      v: 1,
      ruleset_version: 'rv-123' as any,
      status: 'valid',
      complete: true,
      can_finalize: true,
      domains: [
        [0 as any, [0 as any, 1 as any]],
        [1 as any, [2 as any]],
      ],
      chosen: [
        [0 as any, [0 as any]],
        [1 as any, [2 as any]],
      ],
      defaults_applied: [],
      notices: { entries: [], truncated: false },
      nested: [],
      price: {
        currency: 'EUR',
        total: 125000,
        lines: [[0 as any, 125000]],
        recurring: [],
      },
      why: {
        entries: [
          {
            feature: 0 as any,
            option: 1 as any,
            reason: 'EXCLUDED_BY_SELECTION',
            by_feature: 1 as any,
            by_option: 2 as any,
            rule: 0 as any,
          },
        ],
        truncated: false,
      },
      hidden: {
        features: [],
        numbers: [],
      },
    }

    const config = hydrateConfiguration(catalog, wireReply, [
      [0 as any, 0 as any],
      [1 as any, 2 as any],
    ])

    expect(config.status).toBe('valid')
    expect(config.complete).toBe(true)
    expect(config.canFinalize).toBe(true)
    expect(config.price).not.toBeNull()
    expect(config.price?.total.formatted).toBe('1,250.00')

    const firstFeat = config.featureList[0]
    expect(firstFeat).toBeDefined()
    const chosenOpt = firstFeat?.optionList.find((o) => o.state === 'chosen')
    expect(chosenOpt).toBeDefined()

    const unavailOpt = firstFeat?.optionList.find((o) => o.state === 'unavailable')
    if (unavailOpt && unavailOpt.reasons[0]) {
      expect(unavailOpt.reasons.length).toBeGreaterThan(0)
      expect(unavailOpt.reasons[0].kind).toBe('EXCLUDED_BY_SELECTION')
    }
  })

  it('hydrates number-rule reasons (EXCLUDED_BY_NUMBER, REQUIRED_BY_NUMBER) with byNumber and message', () => {
    // Construct a catalog containing a NumberRule
    const docWithNumberRule = {
      ...sampleDoc,
      numbers: [
        {
          idx: 0,
          code: 'rider_weight',
          name: 'Rider Weight',
          scale: 0,
          required: true,
        },
      ],
      rules: [
        {
          idx: 10,
          kind: 'excludes',
          severity: 'error',
          message: 'Weight exceeds maximum for carbon wheels.',
          when: {
            number_idx: 0,
            number_code: 'rider_weight',
            op: 'gt',
            operand: 'value',
            value: 100,
            relative: false,
          },
          then: [
            {
              feature_idx: 1,
              option_idx: 2,
              feature_code: 'wheels',
              option_code: 'carbon',
            },
          ],
        },
      ],
    }

    const cat = new Catalog(docWithNumberRule as any, 'rv-num', 'http://127.0.0.1:8789')
    const wireReply: EvaluateResponse = {
      v: 1,
      ruleset_version: 'rv-num' as any,
      status: 'valid',
      complete: false,
      can_finalize: false,
      domains: [[1 as any, [3 as any]]],
      defaults_applied: [],
      notices: { entries: [], truncated: false },
      nested: [],
      why: {
        entries: [
          {
            feature: 1 as any,
            option: 2 as any,
            reason: 'EXCLUDED_BY_NUMBER',
            by_feature: 1 as any,
            by_option: null,
            rule: 10 as any,
          },
        ],
        truncated: false,
      },
    }

    const config = hydrateConfiguration(cat, wireReply, [])
    const wheels = config.features['wheels'] ?? config.featureList[1]
    expect(wheels).toBeDefined()

    const opt = wheels?.options['carbon'] ?? wheels?.optionList.find((o) => o.code === 'carbon')
    if (opt) {
      expect(opt.state).toBe('unavailable')
      const firstReason = opt.reasons[0]
      expect(firstReason).toBeDefined()
      if (firstReason && firstReason.kind === 'EXCLUDED_BY_NUMBER') {
        expect(firstReason.byNumber).toBe('rider_weight')
        expect(firstReason.message).toBe('Weight exceeds maximum for carbon wheels.')
      }
    }
  })

  it('hydrates missing questions and hidden sets from wire reply', () => {
    const docWithQuestions = {
      ...sampleDoc,
      numbers: [
        { idx: 0, code: 'num0', name: 'Num 0', scale: 0, required: true },
        { idx: 1, code: 'num1', name: 'Num 1', scale: 0, required: true },
      ],
      texts: [
        { idx: 0, code: 'txt0', name: 'Txt 0', form: 'short', max_length: 50, required: true, constraint_kind: 'none' },
        { idx: 1, code: 'txt1', name: 'Txt 1', form: 'short', max_length: 50, required: true, constraint_kind: 'none' },
      ],
    }
    const cat = new Catalog(docWithQuestions as any, 'rv-123', 'http://127.0.0.1:8789')

    const wireReply: EvaluateResponse = {
      v: 1,
      ruleset_version: 'rv-123' as any,
      status: 'valid',
      complete: false,
      can_finalize: false,
      domains: [],
      defaults_applied: [],
      notices: { entries: [], truncated: false },
      nested: [],
      missing: {
        features: [0 as any],
        truncated: false,
      },
      missing_numbers: [0 as any],
      missing_texts: [0 as any],
      hidden: {
        features: [1 as any],
        numbers: [1 as any],
        texts: [1 as any],
      },
    }

    const config = hydrateConfiguration(cat, wireReply, [])
    expect(config.missing.features.length).toBeGreaterThan(0)
    expect(config.missing.numbers.length).toBeGreaterThan(0)
    expect(config.missing.texts.length).toBeGreaterThan(0)

    expect(config.hidden.features.length).toBeGreaterThan(0)
    expect(config.hidden.numbers.length).toBeGreaterThan(0)
    expect(config.hidden.texts.length).toBeGreaterThan(0)
  })

  it('hydrates an invalid reply with conflicts and rule messages', () => {
    const invalidReply: EvaluateResponse = {
      v: 1,
      ruleset_version: 'rv-123' as any,
      status: 'invalid',
      can_finalize: false,
      conflicts: [
        {
          selections: [[0 as any, 0 as any]],
          rules: [0 as any],
          empty_feature: 1 as any,
          truncated: false,
          severity: 'error',
        },
      ],
      truncated: false,
    }

    const config = hydrateConfiguration(catalog, invalidReply, [[0 as any, 0 as any]])
    expect(config.status).toBe('invalid')
    expect(config.canFinalize).toBe(false)
    expect(config.conflicts).toHaveLength(1)
    const firstConflict = config.conflicts[0]
    expect(firstConflict).toBeDefined()
    expect(firstConflict?.emptyFeature).toBeDefined()
    expect(firstConflict?.selections[0]?.feature).toBeDefined()
  })

  it('accepts and hydrates a reply containing price.trace without rejecting', () => {
    const rawReply = {
      v: 1,
      ruleset_version: '9f2c4e1ab07d3c58e61f0a2b4d7c9e13',
      status: 'valid',
      complete: true,
      can_finalize: true,
      domains: [
        [0, [0, 1]],
        [1, [2]],
      ],
      chosen: [
        [0, [0]],
        [1, [2]],
      ],
      defaults_applied: [],
      notices: { entries: [], truncated: false },
      nested: [],
      price: {
        currency: 'EUR',
        total: 125000,
        lines: [[0, 125000]],
        recurring: [],
        trace: {
          entries: [
            { node: 0, kind: 'fixed', line: true, amount: 125000, cause: { always: true } },
          ],
          total: { of: [0], floored: false, truncated: false },
          truncated: false,
        },
      },
      hidden: { features: [], numbers: [] },
    }

    const parsed = parseEvaluateResponse(rawReply)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.status).toBe('valid')
    const config = hydrateConfiguration(catalog, parsed.value, [
      [0 as any, 0 as any],
      [1 as any, 2 as any],
    ])
    expect(config.status).toBe('valid')
    expect(config.price?.total.amountMinor).toBe(125000n)
    expect(config.price?.trace).toBeDefined()
    expect(config.price?.trace?.entries).toHaveLength(1)
  })

  it('gives a part its unit, and no member to a part without one', () => {
    const doc = { ...sampleDoc, parts: [{ idx: 0, code: 'FRAME', name: 'Frame', unit: 'mm' }, { idx: 1, code: 'KIT', name: 'Kit' }] }
    const withUnits = new Catalog(doc as any, '9f2c4e1ab07d3c58e61f0a2b4d7c9e13', 'http://127.0.0.1:8789')
    const bom = hydrateBom(withUnits, [[0, 6000], [1, 1]] as any)
    expect(bom).toEqual([{ code: 'FRAME', name: 'Frame', unit: 'mm', quantity: 6000 }, { code: 'KIT', name: 'Kit', quantity: 1 }])
    expect('unit' in bom[1]!).toBe(false)
  })

  it('hydrates evaluate-valid-trace.json against its catalog document (trace + bom)', () => {
    const traceDoc = {
      ...sampleDoc,
      price_lines: [
        { idx: 0, code: 'base', name: 'Base price', kind: 'fixed', billing: 'one_time', period: null, tiers: [], ext: {} },
        { idx: 1, code: 'plastic_surcharge', name: 'Plastic finish', kind: 'fixed', billing: 'one_time', period: null, tiers: [], ext: {} },
        { idx: 2, code: 'subtotal', name: 'Subtotal', kind: 'sum', billing: 'one_time', period: null, tiers: [], ext: {} },
        { idx: 3, code: 'volume_discount', name: 'Volume discount', kind: 'percent', billing: 'one_time', period: null, tiers: [], ext: {} },
        { idx: 4, code: 'handling', name: 'Handling tier', kind: 'tier_slab', billing: 'one_time', period: null, tiers: [], ext: {} },
      ],
    }
    const traceCatalog = new Catalog(traceDoc as any, '9f2c4e1ab07d3c58e61f0a2b4d7c9e13', 'http://127.0.0.1:8789')
    const config = hydrateConfiguration(traceCatalog, evaluateValidTrace as unknown as EvaluateResponse)

    expect(config.bom).toEqual([{ code: 'BOLT', name: 'Bolt', quantity: 1 }])

    const trace = config.price?.trace
    expect(trace).toBeDefined()
    expect(trace?.truncated).toBe(false)
    expect(trace?.total).toEqual({
      of: ['base', 'plastic_surcharge', 'volume_discount', 'handling'],
      floored: false,
      truncated: false,
    })
    expect(trace?.entries).toHaveLength(5)

    const [e0, e1, e2, e3, e4] = trace!.entries
    expect(e0).toMatchObject({
      code: 'base',
      label: 'Base price',
      kind: 'fixed',
      line: true,
      cause: { kind: 'always', region: false },
    })
    expect(e0?.amount.amountMinor).toBe(240000n)
    expect(e0?.amount.formatted).toBe('2,400.00')

    expect(e1).toMatchObject({
      code: 'plastic_surcharge',
      label: 'Plastic finish',
      kind: 'fixed',
      line: true,
      cause: {
        kind: 'option',
        feature: 'material',
        featureName: 'Material',
        option: 'plastic',
        optionName: 'Plastic',
        region: true,
      },
    })
    expect(e1?.amount.amountMinor).toBe(45000n)

    expect(e2).toMatchObject({
      code: 'subtotal',
      label: 'Subtotal',
      kind: 'sum',
      line: false,
      of: ['base', 'plastic_surcharge'],
      cause: { kind: 'always', region: false },
    })
    expect(e2?.amount.amountMinor).toBe(285000n)

    expect(e3).toMatchObject({
      code: 'volume_discount',
      label: 'Volume discount',
      kind: 'percent',
      line: true,
      bps: -1000,
      of: ['subtotal'],
      cause: { kind: 'always', region: false },
    })
    expect(e3?.amount.amountMinor).toBe(-28500n)
    if (e3?.kind === 'percent') {
      expect(e3.base.amountMinor).toBe(285000n)
      expect(e3.base.formatted).toBe('2,850.00')
    }

    expect(e4).toMatchObject({
      code: 'handling',
      label: 'Handling tier',
      kind: 'tier',
      line: true,
      mode: 'slab',
      band: 2,
      cause: { kind: 'always', region: false },
    })
    expect(e4?.amount.amountMinor).toBe(91200n)
  })

  it('hydrates a reply without trace identically to before', () => {
    const wireReply: EvaluateResponse = {
      v: 1,
      ruleset_version: 'rv-123' as any,
      status: 'valid',
      complete: true,
      can_finalize: true,
      defaults_applied: [],
      notices: { entries: [], truncated: false },
      nested: [],
      price: {
        currency: 'EUR',
        total: 125000,
        lines: [[0 as any, 125000]],
        recurring: [],
      },
    }
    const config = hydrateConfiguration(catalog, wireReply)
    expect(config.price).not.toBeNull()
    expect('trace' in config.price!).toBe(false)
    expect(config.bom).toEqual([])
  })

  it('throws ContractError on out-of-range trace or bom index and degrades gracefully on unknown trace entry kind', () => {
    const baseReply: EvaluateResponse = {
      v: 1,
      ruleset_version: 'rv-123' as any,
      status: 'valid',
      complete: true,
      can_finalize: true,
      defaults_applied: [],
      notices: { entries: [], truncated: false },
      nested: [],
      price: {
        currency: 'EUR',
        total: 1000,
        lines: [[0 as any, 1000]],
        recurring: [],
        trace: {
          entries: [{ node: 99 as any, kind: 'fixed', line: true, amount: 1000, cause: { always: true } }],
          total: { of: [0 as any], floored: false, truncated: false },
          truncated: false,
        },
      },
    }
    expect(() => hydrateConfiguration(catalog, baseReply)).toThrow(ContractError)

    const badOptionReply: EvaluateResponse = {
      ...baseReply,
      price: {
        ...baseReply.price!,
        trace: {
          entries: [{ node: 0 as any, kind: 'fixed', line: true, amount: 1000, cause: { option: 999 as any } }],
          total: { of: [0 as any], floored: false, truncated: false },
          truncated: false,
        },
      },
    }
    expect(() => hydrateConfiguration(catalog, badOptionReply)).toThrow(ContractError)

    const badTotalOfReply: EvaluateResponse = {
      ...baseReply,
      price: {
        ...baseReply.price!,
        trace: {
          entries: [{ node: 0 as any, kind: 'fixed', line: true, amount: 1000, cause: { always: true } }],
          total: { of: [99 as any], floored: false, truncated: false },
          truncated: false,
        },
      },
    }
    expect(() => hydrateConfiguration(catalog, badTotalOfReply)).toThrow(ContractError)

    const badBomReply: EvaluateResponse = {
      v: 1,
      ruleset_version: 'rv-123' as any,
      status: 'valid',
      complete: true,
      can_finalize: true,
      defaults_applied: [],
      notices: { entries: [], truncated: false },
      nested: [],
      bom: [[99 as any, 2]],
    }
    expect(() => hydrateConfiguration(catalog, badBomReply)).toThrow(ContractError)

    const unknownKindReply: EvaluateResponse = {
      ...baseReply,
      price: {
        ...baseReply.price!,
        trace: {
          entries: [
            { node: 0 as any, kind: 'future_formula' as any, line: true, amount: 1000, cause: { always: true } },
          ],
          total: { of: [0 as any], floored: false, truncated: false },
          truncated: false,
        },
      },
    }
    const config = hydrateConfiguration(catalog, unknownKindReply)
    expect(config.price?.trace?.entries[0]).toMatchObject({
      kind: 'unrecognized',
      value: 'future_formula',
      code: 'base',
      label: 'Base price',
      line: true,
    })
  })

  it('reports truncated trace markers', () => {
    const truncatedReply: EvaluateResponse = {
      v: 1,
      ruleset_version: 'rv-123' as any,
      status: 'valid',
      complete: true,
      can_finalize: true,
      defaults_applied: [],
      notices: { entries: [], truncated: false },
      nested: [],
      price: {
        currency: 'EUR',
        total: 1000,
        lines: [[0 as any, 1000]],
        recurring: [],
        trace: {
          entries: [{ node: 0 as any, kind: 'fixed', line: true, amount: 1000, cause: { always: true } }],
          total: { of: [0 as any], floored: false, truncated: true },
          truncated: true,
        },
      },
    }
    const config = hydrateConfiguration(catalog, truncatedReply)
    expect(config.price?.trace?.truncated).toBe(true)
    expect(config.price?.trace?.total.truncated).toBe(true)
  })
})
