import { describe, expect, it } from 'vitest'
import sampleDoc from '../../../api-types/examples/catalog-document-numbers.json' with { type: 'json' }
import { Catalog } from '../../src/catalog'
import { InvalidAnswerError, OsnovaError } from '../../src/errors'
import { Session } from '../../src/session'
import type { Transport } from '../../src/transport'

describe('Strict answer input (Item 5)', () => {
  const catalog = new Catalog(sampleDoc as any, 'rv-numbers', 'http://127.0.0.1:8789')
  const mockTransport = {
    post: async () => ({
      v: 1,
      ruleset_version: 'rv-numbers',
      status: 'valid',
      complete: true,
      can_finalize: true,
      domains: [],
      defaults_applied: [],
      notices: { entries: [], truncated: false },
      nested: [],
    }),
  } as unknown as Transport

  it('rejects unknown question codes with InvalidAnswerError', () => {
    const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

    expect(() => session.setAnswer('nonexistent_code', 'value')).toThrow(InvalidAnswerError)
    try {
      session.setAnswer('nonexistent_code', 'value')
      expect.unreachable()
    } catch (err) {
      expect(err).toBeInstanceOf(InvalidAnswerError)
      expect(err).toBeInstanceOf(OsnovaError)
      expect((err as InvalidAnswerError).code).toBe('INVALID_ANSWER')
      expect((err as InvalidAnswerError).message).toContain('nonexistent_code')
    }
  })

  it('rejects unknown option code for single-select and multi-select features', () => {
    const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

    // 'material' feature only allows 'steel' or 'plastic'
    expect(() => session.setAnswer('material', 'titanium')).toThrow(InvalidAnswerError)

    // 'extras' multi-select feature
    expect(() => session.setAnswer('extras', ['cover', 'gold_plating'])).toThrow(InvalidAnswerError)
  })

  it('rejects wrong value types for question kinds', () => {
    const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

    // Feature question requires string or string[]
    expect(() => session.setAnswer('material', 123 as any)).toThrow(InvalidAnswerError)

    // Number question requires safe integer number
    expect(() => session.setAnswer('width', 'wide' as any)).toThrow(InvalidAnswerError)
    expect(() => session.setAnswer('width', [100] as any)).toThrow(InvalidAnswerError)
  })

  it('rejects raw floating point numbers for scale-1, scale-0, date and time questions', () => {
    const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

    // 'width' has scale: 1 (so 25 means 2.5 mm)
    // Passing 2.5 raw number must be rejected!
    expect(() => session.setAnswer('width', 2.5)).toThrow(InvalidAnswerError)
    try {
      session.setAnswer('width', 2.5)
      expect.unreachable()
    } catch (err) {
      expect(err).toBeInstanceOf(InvalidAnswerError)
      expect((err as InvalidAnswerError).message).toContain('integer in question scale')
    }

    // Passing 25 (integer in scale 1) is accepted
    expect(() => session.setAnswer('width', 25)).not.toThrow()
    expect(session.toRequest().numbers).toEqual([[0, 25]])

    // Test NaN and Infinity
    expect(() => session.setAnswer('width', NaN)).toThrow(InvalidAnswerError)
    expect(() => session.setAnswer('width', Infinity)).toThrow(InvalidAnswerError)

    // Test non-safe integer
    expect(() => session.setAnswer('width', Number.MAX_SAFE_INTEGER + 1000)).toThrow(InvalidAnswerError)
  })

  it('rejects in session.answer() and rejects the returned promise', async () => {
    const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

    await expect(session.answer({ width: 2.5 })).rejects.toThrow(InvalidAnswerError)
    await expect(session.answer({ nonexistent: 'foo' })).rejects.toThrow(InvalidAnswerError)
    await expect(session.answer({ material: 'bad_option' })).rejects.toThrow(InvalidAnswerError)
  })
})
