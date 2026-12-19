import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseEvaluateRequest, parseEvaluateResponse } from './strict'
import { examplesDir, readJson } from './load'

const validReq = () => structuredClone(readJson(join(examplesDir, 'evaluate-request.json'))) as Record<string, unknown>
const validResp = () => structuredClone(readJson(join(examplesDir, 'evaluate-valid-schedules.json'))) as Record<string, unknown>

describe('price_trace in EvaluateRequest', () => {
  it('accepts price_trace in want alone and with other want values', () => {
    for (const want of [
      ['price_trace'],
      ['bom'],
      ['price', 'price_trace'],
      ['domains', 'why', 'bom', 'price_detail', 'price_trace'],
    ]) {
      const r = validReq()
      r['want'] = want
      expect(parseEvaluateRequest(r).ok, JSON.stringify(want)).toBe(true)
    }
    const old = validReq()
    old['want'] = ['price_if_complete', 'price_trace']
    expect(parseEvaluateRequest(old).ok).toBe(false)
  })

  it('rejects duplicate price_trace in want', () => {
    const r = validReq()
    r['want'] = ['price_trace', 'price_trace']
    expect(parseEvaluateRequest(r).ok).toBe(false)
  })
})

describe('price.trace in EvaluateResponse', () => {
  const sampleTrace = {
    entries: [
      { node: 0, kind: 'fixed', line: true, amount: 240000, cause: { always: true } },
      { node: 1, kind: 'fixed', line: true, amount: 45000, cause: { option: 12, region: true } },
      { node: 2, kind: 'sum', line: false, amount: 285000, of: [0, 1], cause: { always: true } },
      { node: 3, kind: 'percent', line: true, amount: -28500, bps: -1000, of: [2], base: 285000, cause: { always: true } },
      { node: 4, kind: 'tier', line: true, amount: 91200, mode: 'slab', band: 2, cause: { always: true } },
      {
        node: 5,
        kind: 'block',
        line: true,
        amount: 5000,
        included: 10,
        extra: 5,
        blocks: 1,
        number: 0,
        quantity: 15,
        way: 'lead',
        cause: { option: 3 },
      },
    ],
    total: { of: [0, 1, 3, 4, 5], floored: false, truncated: false },
    truncated: false,
  }

  it('accepts a valid price.trace with all five entry kinds', () => {
    const resp = validResp()
    const price = resp['price'] as Record<string, unknown>
    expect(parseEvaluateResponse({ ...resp, price: { ...price, trace: sampleTrace } }).ok).toBe(true)
  })

  it('accepts an empty price.trace', () => {
    const resp = validResp()
    const price = resp['price'] as Record<string, unknown>
    expect(
      parseEvaluateResponse({
        ...resp,
        price: { ...price, trace: { entries: [], total: { of: [], floored: false, truncated: false }, truncated: false } },
      }).ok,
    ).toBe(true)
  })

  it('rejects malformed price.trace objects', () => {
    const resp = validResp()
    const price = resp['price'] as Record<string, unknown>
    for (const bad of [
      { entries: [], truncated: false }, // missing total
      { entries: [], total: { of: [], floored: false }, truncated: false }, // missing total.truncated
      { entries: [], total: { of: [], floored: false, truncated: false } }, // missing truncated
      { ...sampleTrace, extra: 1 },
      {
        ...sampleTrace,
        entries: [{ node: 0, kind: 'tier', line: true, amount: 100, band: 0, cause: { always: true } }], // missing mode
      },
      {
        ...sampleTrace,
        entries: [{ node: 0, kind: 'fixed', line: true, amount: 100, cause: {} }], // empty cause
      },
      {
        ...sampleTrace,
        entries: [{ node: 0, kind: 'fixed', line: true, amount: 100, cause: { always: true, option: 1 } }], // both always and option
      },
      {
        ...sampleTrace,
        entries: Array.from({ length: 257 }, (_, i) => ({
          node: i,
          kind: 'fixed',
          line: true,
          amount: 100,
          cause: { always: true },
        })),
      },
      {
        ...sampleTrace,
        total: { of: Array.from({ length: 257 }, (_, i) => i), floored: false, truncated: false },
      },
    ]) {
      expect(parseEvaluateResponse({ ...resp, price: { ...price, trace: bad } }).ok, JSON.stringify(bad)).toBe(false)
    }
  })
})
