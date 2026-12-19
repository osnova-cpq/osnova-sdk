import { describe, expect, it, vi } from 'vitest'
import sampleDoc from '../../../api-types/examples/catalog-document.json' with { type: 'json' }
import sampleNumbersDoc from '../../../api-types/examples/catalog-document-numbers.json' with { type: 'json' }
import { Catalog } from '../../src/catalog'
import { AbortError, HttpError } from '../../src/errors'
import { Session } from '../../src/session'
import type { Transport } from '../../src/transport'

function createMockResponse(v = 'rv-123', selections: [number, number][] = []) {
  return {
    v: 1,
    ruleset_version: v,
    status: 'valid',
    complete: true,
    can_finalize: true,
    domains: [],
    defaults_applied: [],
    notices: { entries: [], truncated: false },
    nested: [],
  }
}

describe('Session debounce, superseding, and refused attribution fixes (Items 1-4)', () => {
  const catalog = new Catalog(sampleDoc as any, 'rv-123', 'http://127.0.0.1:8789')
  const numbersCatalog = new Catalog(sampleNumbersDoc as any, 'rv-numbers', 'http://127.0.0.1:8789')

  // Item 1: Debounce
  describe('Debounce handling (Item 1)', () => {
    it('two debounced calls keep all answers and all callers settle with the same configuration', async () => {
      let callCount = 0
      let lastBody: any = null
      const mockTransport = {
        post: vi.fn().mockImplementation(async (_path: string, body: any) => {
          callCount++
          lastBody = body
          return createMockResponse('rv-123', body.selections)
        }),
      } as unknown as Transport

      const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

      const p1 = session.answer({ size: 'small' }, { debounceMs: 20 })
      const p2 = session.answer({ material: 'steel' }, { debounceMs: 20 })

      const [c1, c2] = await Promise.all([p1, p2])

      expect(c1).toBe(c2)
      expect(callCount).toBe(1)
      expect(lastBody.selections).toHaveLength(2)
      expect(c1.features['size']?.selected).toEqual(['small'])
      expect(c1.features['material']?.selected).toEqual(['steel'])
    })

    it('three debounced calls keep all answers and resolve all promises', async () => {
      let callCount = 0
      const mockTransport = {
        post: vi.fn().mockImplementation(async (_path: string, body: any) => {
          callCount++
          return createMockResponse('rv-123', body.selections)
        }),
      } as unknown as Transport

      const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

      const p1 = session.answer({ size: 'small' }, { debounceMs: 20 })
      const p2 = session.answer({ material: 'steel' }, { debounceMs: 20 })
      const p3 = session.answer({ gift: 'on' }, { debounceMs: 20 })

      const [c1, c2, c3] = await Promise.all([p1, p2, p3])

      expect(c1).toBe(c2)
      expect(c2).toBe(c3)
      expect(callCount).toBe(1)
      expect(c1.features['size']?.selected).toEqual(['small'])
      expect(c1.features['material']?.selected).toEqual(['steel'])
      expect(c1.features['gift']?.selected).toEqual(['on'])
    })

    it('mixes debounced and non-debounced calls without losing answers', async () => {
      let callCount = 0
      const mockTransport = {
        post: vi.fn().mockImplementation(async (_path: string, body: any) => {
          callCount++
          return createMockResponse('rv-123', body.selections)
        }),
      } as unknown as Transport

      const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

      const p1 = session.answer({ size: 'small' }, { debounceMs: 50 })
      const p2 = session.answer({ material: 'steel' }) // non-debounced

      const [c1, c2] = await Promise.all([p1, p2])

      expect(c1).toBe(c2)
      expect(c1.features['size']?.selected).toEqual(['small'])
      expect(c1.features['material']?.selected).toEqual(['steel'])
    })

    it('rejects pending debounced promises with AbortError when destroy() is called', async () => {
      const mockTransport = {
        post: vi.fn().mockResolvedValue(createMockResponse()),
      } as unknown as Transport

      const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

      const p1 = session.answer({ size: 'small' }, { debounceMs: 50 })
      session.destroy()

      await expect(p1).rejects.toThrow(AbortError)
    })
  })

  // Item 2: Superseded callers must not reject
  describe('Superseded callers (Item 2)', () => {
    it('200 rapid answers: every promise resolves, no AbortError, last configuration delivered, 1 request at rest', async () => {
      let inFlight = 0
      let maxInFlight = 0
      const mockTransport = {
        post: vi.fn().mockImplementation(async (_path: string, body: any, options?: { signal?: AbortSignal }) => {
          inFlight++
          if (inFlight > maxInFlight) maxInFlight = inFlight

          return new Promise((resolve, reject) => {
            const delay = Math.floor(Math.random() * 15)
            const timer = setTimeout(() => {
              inFlight--
              resolve(createMockResponse('rv-123', body.selections))
            }, delay)

            options?.signal?.addEventListener('abort', () => {
              clearTimeout(timer)
              inFlight--
              reject(new AbortError())
            })
          })
        }),
      } as unknown as Transport

      const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

      const promises: Promise<any>[] = []
      for (let i = 0; i < 200; i++) {
        const sizeVal = i % 2 === 0 ? 'small' : 'large'
        promises.push(session.answer({ size: sizeVal }))
      }

      const results = await Promise.all(promises)
      expect(results).toHaveLength(200)

      // The last answered value was large (i = 199 is odd)
      const lastConfig = results[199]
      expect(lastConfig.features['size']?.selected).toEqual(['large'])

      // At rest, exactly 0 or 1 request in flight
      expect(session.inFlightCount).toBe(0)
    })
  })

  // Item 3: Failure of superseded request is dropped
  describe('Failure of superseded request (Item 3)', () => {
    it('drops error from an older superseded request and resolves with newer successful result', async () => {
      let callCount = 0
      const mockTransport = {
        post: vi.fn().mockImplementation(async (_path: string, body: any, options?: { signal?: AbortSignal }) => {
          callCount++
          const myCall = callCount

          if (myCall === 1) {
            // First call fails after a delay
            return new Promise((_, reject) => {
              setTimeout(() => {
                reject(new Error('Network error on old call'))
              }, 20)
            })
          }

          // Second call succeeds
          return new Promise((resolve) => {
            setTimeout(() => {
              resolve(createMockResponse('rv-123', body.selections))
            }, 30)
          })
        }),
      } as unknown as Transport

      const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

      const p1 = session.answer({ size: 'small' })
      // Yield to let p1 kick off its network request
      await new Promise((r) => setTimeout(r, 5))

      // Fire second answer to supersede the first
      const p2 = session.answer({ material: 'steel' })

      // Both p1 and p2 should resolve cleanly without throwing 'Network error on old call'
      const [c1, c2] = await Promise.all([p1, p2])
      expect(c1).toBe(c2)
      expect(c2.status).toBe('valid')
      expect(c2.features['material']?.selected).toEqual(['steel'])
    })
  })

  // Item 4: Refused-input attribution must never guess & bounded resend
  describe('Refused-input attribution (Item 4)', () => {
    it('throws original error without guessing index 0 if field is not an exact match', async () => {
      const mockTransport = {
        post: vi.fn().mockRejectedValue(
          new HttpError(400, 'NUMBER_OUT_OF_RANGE', 'Out of range error', 'unparsable_field_name')
        ),
      } as unknown as Transport

      const session = new Session(numbersCatalog, mockTransport, { region: 'EU', currency: 'EUR' })
      session.setAnswer('width', 200)

      // Must throw HttpError directly, NOT drop width answer, NOT assign to wrong index
      await expect(session.evaluate()).rejects.toThrow(HttpError)
      expect(session.toRequest().numbers).toEqual([[0, 200]])
    })

    it('caps resends at the number of answers and throws if all resends fail', async () => {
      let callCount = 0
      const mockTransport = {
        post: vi.fn().mockImplementation(async () => {
          callCount++
          // Always reject with NUMBER_OUT_OF_RANGE on numbers[0]
          throw new HttpError(400, 'NUMBER_OUT_OF_RANGE', 'Invalid number', 'numbers[0]')
        }),
      } as unknown as Transport

      const session = new Session(numbersCatalog, mockTransport, { region: 'EU', currency: 'EUR' })
      session.setAnswer('width', 200)

      // Exactly 1 answer present, so bounded resend must cap and throw
      await expect(session.evaluate()).rejects.toThrow(HttpError)
      expect(callCount).toBeLessThanOrEqual(2)
    })
  })
})
