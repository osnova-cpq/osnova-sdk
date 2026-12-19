import type { EvaluateRequest, EvaluateResponse } from '@osnova-cpq/api-types'
import { describe, expect, it } from 'vitest'
import { resolveOption, type ResolveDocument } from '../src/resolve'

const VERSION = 'a'.repeat(32)

const DOC: ResolveDocument = {
  features: [
    { idx: 0, code: 'profile', name: 'Profile', kind: 'single_choice', options: [0, 1, 2] },
    { idx: 1, code: 'lamination', name: 'Lamination', kind: 'single_choice', options: [3, 4] },
    { idx: 2, code: 'glazing', name: 'Glazing', kind: 'single_choice', options: [5, 6, 7] },
    { idx: 3, code: 'hardware', name: 'Hardware', kind: 'single_choice', options: [8, 9] },
  ],
  options: [
    { idx: 0, code: 'p60', name: '60 mm' },
    { idx: 1, code: 'p70', name: '70 mm' },
    { idx: 2, code: 'p82', name: '82 mm' },
    { idx: 3, code: 'white', name: 'White' },
    { idx: 4, code: 'anthracite', name: 'Anthracite' },
    { idx: 5, code: 'single', name: 'Single' },
    { idx: 6, code: 'double', name: 'Double' },
    { idx: 7, code: 'triple', name: 'Triple' },
    { idx: 8, code: 'basic', name: 'Basic' },
    { idx: 9, code: 'rc2', name: 'RC2 Security' },
  ],
  numbers: [{ idx: 0, code: 'width_mm', name: 'Width' }],
  rules: [{ idx: 0, message: 'Width > 1800 excludes Basic', when: { number_code: 'width_mm' } }],
}

function mockSolve(req: EvaluateRequest, opts?: { useByNumber?: boolean; impossible?: boolean }): EvaluateResponse {
  const sel = new Map<number, number>(req.selections ?? [])
  const leftEmpty = new Set<number>(req.left_empty ?? [])
  const defaultsApplied: [number, number][] = []

  if (req.fill_defaults) {
    const defaults: [number, number][] = [[0, 0], [1, 3], [2, 6], [3, 8]]
    for (const [f, o] of defaults) {
      if (!sel.has(f) && !leftEmpty.has(f)) {
        if (f === 0 && (sel.get(1) === 4 || sel.get(2) === 7 || sel.get(3) === 9)) continue
        sel.set(f, o)
        defaultsApplied.push([f, o])
      }
    }
  }

  const profile = sel.get(0)
  const lam = sel.get(1)
  const glazing = sel.get(2)
  const hw = sel.get(3)
  const width = req.numbers?.find(([idx]) => idx === 0)?.[1] ?? 1200

  if (opts?.impossible && lam === 4) {
    return {
      v: 1,
      ruleset_version: VERSION,
      status: 'invalid',
      conflicts: [{ selections: [[1, 4]], rules: [0], empty_feature: 1, truncated: false, severity: 'error' }],
      truncated: false,
      can_finalize: false,
    } as unknown as EvaluateResponse
  }

  const conflicts: { selections: [number, number][]; rules: number[]; empty_feature: number; truncated: boolean }[] = []
  if (profile === 0 && lam === 4) conflicts.push({ selections: [[0, 0], [1, 4]], rules: [], empty_feature: 1, truncated: false })
  if (profile !== undefined && profile !== 2 && glazing === 7) conflicts.push({ selections: [[0, profile], [2, 7]], rules: [], empty_feature: 2, truncated: false })
  if (profile === 0 && hw === 9) conflicts.push({ selections: [[0, 0], [3, 9]], rules: [], empty_feature: 3, truncated: false })
  if (glazing === 5 && hw === 9) conflicts.push({ selections: [[2, 5], [3, 9]], rules: [], empty_feature: 3, truncated: false })
  if (width > 1800 && hw === 8) conflicts.push({ selections: [[3, 8]], rules: [0], empty_feature: 3, truncated: false })

  if (conflicts.length > 0) {
    return { v: 1, ruleset_version: VERSION, status: 'invalid', conflicts, truncated: false, can_finalize: false } as unknown as EvaluateResponse
  }

  const d0 = [0, 1, 2].filter((o) => !(o === 0 && (lam === 4 || glazing === 7 || hw === 9)) && !(o === 1 && glazing === 7))
  const d1 = [3, 4].filter((o) => !(profile === 0 && o === 4))
  const d2 = [5, 6, 7].filter((o) => !(o === 7 && profile !== undefined && profile !== 2) && !(o === 5 && hw === 9))
  const d3 = [8, 9].filter((o) => !(o === 9 && (profile === 0 || glazing === 5)) && !(o === 8 && width > 1800))

  const unavailable: any[] = []
  if (profile === 0) {
    unavailable.push(
      { feature: 1, option: 4, reason: 'EXCLUDED_BY_SELECTION', by_feature: 0, by_option: 0, rule: null },
      { feature: 2, option: 7, reason: 'EXCLUDED_BY_SELECTION', by_feature: 0, by_option: 0, rule: null },
      { feature: 3, option: 9, reason: 'EXCLUDED_BY_SELECTION', by_feature: 0, by_option: 0, rule: null },
    )
  }
  if (glazing === 5) {
    unavailable.push({ feature: 3, option: 9, reason: 'EXCLUDED_BY_SELECTION', by_feature: 2, by_option: 5, rule: null })
  }
  if (width > 1800) {
    unavailable.push(
      opts?.useByNumber
        ? { feature: 3, option: 8, reason: 'EXCLUDED_BY_NUMBER', by_feature: 3, by_option: null, by_number: 0, rule: null }
        : { feature: 3, option: 8, reason: 'EXCLUDED_BY_NUMBER', by_feature: 3, by_option: null, rule: 0 },
    )
  }

  const missingFeatures = [0, 1, 2, 3].filter((f) => !sel.has(f))
  const complete = missingFeatures.length === 0
  const total =
    (profile === 2 ? 750000 : profile === 1 ? 620000 : 500000) +
    (lam === 4 ? 80000 : 0) +
    (glazing === 7 ? 100000 : 0) +
    (hw === 9 ? 50000 : 0)

  return {
    v: 1,
    ruleset_version: VERSION,
    status: 'valid',
    complete,
    can_finalize: complete,
    domains: [
      [0, profile !== undefined ? [profile] : d0],
      [1, lam !== undefined ? [lam] : d1],
      [2, glazing !== undefined ? [glazing] : d2],
      [3, hw !== undefined ? [hw] : d3],
    ],
    why: { entries: unavailable, truncated: false },
    defaults_applied: defaultsApplied,
    missing: { features: missingFeatures, truncated: false },
    notices: { entries: [], truncated: false },
    ...(complete ? { price: { currency: 'UAH', lines: [[0, total]], total, recurring: [] } } : {}),
  } as unknown as EvaluateResponse
}

describe('@osnova-cpq/client/resolve', () => {
  it('resolves a single-culprit blocked option with human-readable patch names in <= 3 calls', async () => {
    const res = await resolveOption({
      document: DOC,
      rulesetVersion: VERSION,
      region: 'UA',
      currency: 'UAH',
      questionCode: 'lamination',
      optionCode: 'anthracite',
      answers: [
        { question: 'profile', option: 'p60' },
        { question: 'lamination', option: 'white' },
        { question: 'glazing', option: 'double' },
        { question: 'hardware', option: 'basic' },
      ],
      evaluate: async (req) => mockSolve(req),
    })

    expect(res.status).toBe('resolved')
    if (res.status !== 'resolved') return
    expect(res.callsUsed).toBeLessThanOrEqual(3)
    expect(res.complete).toBe(true)
    expect(res.beforeTotalMinor).toBe(500000)
    expect(res.afterTotalMinor).toBe(700000)
    expect(res.patch).toEqual([
      { question: 'profile', questionName: 'Profile', option: 'p70', optionName: '70 mm', action: 'change' },
      { question: 'lamination', questionName: 'Lamination', option: 'anthracite', optionName: 'Anthracite', action: 'change' },
    ])
  })

  it('drops multiple culprits from why.entries in <= 3 calls', async () => {
    const res = await resolveOption({
      document: DOC,
      rulesetVersion: VERSION,
      region: 'UA',
      currency: 'UAH',
      questionCode: 'hardware',
      optionCode: 'rc2',
      answers: [
        { question: 'profile', option: 'p60' },
        { question: 'lamination', option: 'white' },
        { question: 'glazing', option: 'single' },
        { question: 'hardware', option: 'basic' },
      ],
      evaluate: async (req) => mockSolve(req),
    })

    expect(res.status).toBe('resolved')
    if (res.status !== 'resolved') return
    expect(res.callsUsed).toBeLessThanOrEqual(3)
    expect(res.complete).toBe(true)
    expect(res.effectiveAnswers.find((a) => a.question === 'hardware')?.option).toBe('rc2')
    expect(res.patch.map((p) => p.question)).toContain('profile')
    expect(res.patch.map((p) => p.question)).toContain('glazing')
  })

  it('returns resolved in 1 call when target is already selected and complete', async () => {
    const res = await resolveOption({
      document: DOC,
      rulesetVersion: VERSION,
      region: 'UA',
      currency: 'UAH',
      questionCode: 'lamination',
      optionCode: 'white',
      answers: [
        { question: 'profile', option: 'p60' },
        { question: 'lamination', option: 'white' },
        { question: 'glazing', option: 'double' },
        { question: 'hardware', option: 'basic' },
      ],
      evaluate: async (req) => mockSolve(req),
    })
    expect(res.status).toBe('resolved')
    expect(res.callsUsed).toBe(1)
  })

  it('leaves EXCLUDED_BY_NUMBER unresolved with number code and name (via rule.when.number_code and by_number)', async () => {
    for (const useByNumber of [false, true]) {
      const res = await resolveOption({
        document: DOC,
        rulesetVersion: VERSION,
        region: 'UA',
        currency: 'UAH',
        questionCode: 'hardware',
        optionCode: 'basic',
        answers: [
          { question: 'profile', option: 'p70' },
          { question: 'lamination', option: 'white' },
          { question: 'glazing', option: 'double' },
          { question: 'hardware', option: 'rc2' },
        ],
        numbers: [[0, 2000]],
        evaluate: async (req) => mockSolve(req, { useByNumber }),
      })
      expect(res.status).toBe('unresolved')
      if (res.status !== 'unresolved') return
      expect(res.reason).toBe('EXCLUDED_BY_NUMBER')
      expect(res.callsUsed).toBe(1)
      expect(res.blockingNumbers).toEqual([{ code: 'width_mm', name: 'Width' }])
    }
  })

  it('returns UNRESOLVED when no valid configuration is found within 3 calls', async () => {
    const res = await resolveOption({
      document: DOC,
      rulesetVersion: VERSION,
      region: 'UA',
      currency: 'UAH',
      questionCode: 'lamination',
      optionCode: 'anthracite',
      answers: [
        { question: 'profile', option: 'p60' },
        { question: 'lamination', option: 'white' },
        { question: 'glazing', option: 'double' },
        { question: 'hardware', option: 'basic' },
      ],
      evaluate: async (req) => mockSolve(req, { impossible: true }),
    })
    expect(res.status).toBe('unresolved')
    if (res.status !== 'unresolved') return
    expect(res.reason).toBe('UNRESOLVED')
    expect(res.callsUsed).toBeLessThanOrEqual(3)
  })
  describe('complete: false (a person asks mid-way)', () => {
    const midWay = {
      document: DOC,
      rulesetVersion: VERSION,
      region: 'UA',
      currency: 'UAH',
      questionCode: 'lamination',
      optionCode: 'anthracite',
      answers: [
        { question: 'profile', option: 'p60' },
        { question: 'lamination', option: 'white' },
      ],
      // the questions the person has not answered yet and that take no default here
      leftEmpty: ['glazing', 'hardware'],
      evaluate: async (req: EvaluateRequest) => mockSolve(req),
    }

    it('answers only the cleared culprit and leaves the questions the person has not reached', async () => {
      const res = await resolveOption({ ...midWay, complete: false })
      expect(res.status).toBe('resolved')
      if (res.status !== 'resolved') return
      expect(res.callsUsed).toBeLessThanOrEqual(3)
      expect(res.complete).toBe(false)
      expect(res.patch).toEqual([
        { question: 'profile', questionName: 'Profile', option: 'p70', optionName: '70 mm', action: 'change' },
        { question: 'lamination', questionName: 'Lamination', option: 'anthracite', optionName: 'Anthracite', action: 'change' },
      ])
      expect(res.effectiveAnswers.some((a) => a.question === 'glazing' || a.question === 'hardware')).toBe(false)
    })

    it('still finishes every missing question by default (the MCP tool)', async () => {
      const res = await resolveOption(midWay)
      expect(res.status).toBe('resolved')
      if (res.status !== 'resolved') return
      expect(res.complete).toBe(true)
      expect(res.patch.map((e) => e.question).sort()).toEqual(['glazing', 'hardware', 'lamination', 'profile'])
    })
  })
})
