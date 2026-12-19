// Feature 020: rules over numbers and dates in public contracts (ReasonCode, catalog document, evaluation response).
import Ajv2020 from 'ajv/dist/2020.js'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { examplesDir, readJson, schemaFiles, schemasDir, readSchema, registerKeywords } from './load'

function validator(name: string) {
  const ajv = new Ajv2020({ strict: true, allErrors: true })
  registerKeywords(ajv)
  for (const f of schemaFiles()) ajv.addSchema(readSchema(join(schemasDir, f)), f)
  return ajv.getSchema(name)!
}

describe('ReasonCode in common.schema.json', () => {
  it('includes EXCLUDED_BY_NUMBER and REQUIRED_BY_NUMBER', () => {
    const common = readJson(join(schemasDir, 'common.schema.json')) as any
    const reasons: string[] = common.$defs.ReasonCode['x-known-values']
    expect(reasons).toContain('EXCLUDED_BY_NUMBER')
    expect(reasons).toContain('REQUIRED_BY_NUMBER')
  })
})

describe('number rules in catalog document', () => {
  const ok = validator('catalog-document.schema.json')
  const base = () => readJson(join(examplesDir, 'catalog-document.json')) as any

  it('validates a document with a number rule', () => {
    const doc = base()
    doc.rules.push({
      idx: doc.rules.length,
      kind: 'requires',
      severity: 'error',
      message: 'Louvres wider than 750 mm need the reinforced frame.',
      when: {
        number_idx: 0,
        number_code: 'louvre_width',
        op: 'gt',
        operand: 'value',
        value: 750,
        relative: false,
      },
      then: {
        feature_idx: 0,
        option_idx: 1,
        feature_code: 'frame',
        option_code: 'reinforced',
      },
      ext: {},
    })
    expect(ok(doc), JSON.stringify(ok.errors)).toBe(true)
  })

  it('rejects a rule with both if and when or neither', () => {
    const doc = base()
    const badBoth = {
      idx: doc.rules.length,
      kind: 'requires',
      severity: 'error',
      message: 'Bad rule',
      if: { feature_idx: 0, option_idx: 0, feature_code: 'a', option_code: 'a0' },
      when: { number_idx: 0, number_code: 'w', op: 'gt', operand: 'value', value: 10, relative: false },
      then: { feature_idx: 0, option_idx: 1, feature_code: 'a', option_code: 'a1' },
      ext: {},
    }
    expect(ok({ ...doc, rules: [badBoth] })).toBe(false)

    const badNeither = {
      idx: doc.rules.length,
      kind: 'requires',
      severity: 'error',
      message: 'Bad rule',
      then: { feature_idx: 0, option_idx: 1, feature_code: 'a', option_code: 'a1' },
      ext: {},
    }
    expect(ok({ ...doc, rules: [badNeither] })).toBe(false)
  })
})

describe('number rules in evaluate response', () => {
  const ok = validator('evaluate-response.schema.json')
  const base = () => readJson(join(examplesDir, 'evaluate-valid-why.json')) as any

  it('validates reasons EXCLUDED_BY_NUMBER and REQUIRED_BY_NUMBER', () => {
    const res = base()
    res.why.entries.push({
      feature: 0,
      option: 0,
      reason: 'EXCLUDED_BY_NUMBER',
      by_feature: 0,
      by_option: null,
      rule: 5,
    })
    res.why.entries.push({
      feature: 1,
      option: 2,
      reason: 'REQUIRED_BY_NUMBER',
      by_feature: 1,
      by_option: null,
      rule: 6,
    })
    expect(ok(res), JSON.stringify(ok.errors)).toBe(true)
  })

  it('validates a conflict with empty selections and rules only', () => {
    const invalidDoc = readJson(join(examplesDir, 'evaluate-invalid.json')) as any
    invalidDoc.conflicts = [
      {
        severity: 'error',
        selections: [],
        rules: [4, 5],
        finished: [],
        limits: [],
        empty_feature: 0,
        truncated: false,
      },
    ]
    expect(ok(invalidDoc), JSON.stringify(ok.errors)).toBe(true)
  })
})
