import { describe, expect, it, vi } from 'vitest'
import sampleDoc from '../../../api-types/examples/catalog-document.json' with { type: 'json' }
import { Catalog } from '../../src/catalog'
import {
  ContractError,
  InvalidAnswerError,
  NetworkError,
  OsnovaError,
} from '../../src/errors'
import { hydrateConfiguration } from '../../src/hydrate'
import { Session } from '../../src/session'
import type { Transport } from '../../src/transport'

function createValidReply(v = 'rv-123') {
  return {
    v: 1,
    ruleset_version: v,
    status: 'valid' as const,
    complete: true,
    can_finalize: true,
    domains: [
      [0, [0, 1]],
      [1, [0, 1]],
      [2, [0, 1, 2]],
      [3, [0, 1]],
    ],
    defaults_applied: [],
    notices: { entries: [], truncated: false },
    nested: [],
  }
}

describe('Second Fix Pass (Items 1-5)', () => {
  const catalog = new Catalog(sampleDoc as any, 'rv-123', 'http://127.0.0.1:8789')

  // Item 1 & 5: Failure after request does not hang caller & settles waiters
  describe('Failure settlement and unhandled rejection protection (Item 1 & 5)', () => {
    it('rejects within one tick on hydration failure without hanging or unhandled rejection, inFlight returns to 0, session recovers', async () => {
      let callCount = 0
      const mockTransport = {
        post: vi.fn().mockImplementation(async () => {
          callCount++
          if (callCount === 1) {
            // Bad reply: domain references non-existent feature index 99
            return {
              v: 1,
              ruleset_version: 'rv-123',
              status: 'valid',
              complete: true,
              can_finalize: true,
              domains: [[99, [0, 1]]],
              defaults_applied: [],
              notices: { entries: [], truncated: false },
              nested: [],
            }
          }
          // Subsequent call succeeds
          return createValidReply()
        }),
      } as unknown as Transport

      const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

      // First call fails hydration
      const p1 = session.answer({ size: 'small' })
      await expect(p1).rejects.toThrow(ContractError)
      expect(session.inFlightCount).toBe(0)

      // Session stays usable: next answer works
      const config2 = await session.answer({ size: 'large' })
      expect(config2.status).toBe('valid')
      expect(session.inFlightCount).toBe(0)
    })

    it('converts raw transport Error to OsnovaError, inFlight returns to 0, and session recovers', async () => {
      let callCount = 0
      const mockTransport = {
        post: vi.fn().mockImplementation(async () => {
          callCount++
          if (callCount === 1) {
            throw new Error('fetch failed (raw node error)')
          }
          return createValidReply()
        }),
      } as unknown as Transport

      const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

      await expect(session.answer({ size: 'small' })).rejects.toThrow(OsnovaError)
      expect(session.inFlightCount).toBe(0)

      // Recovers on next call
      const config = await session.answer({ size: 'large' })
      expect(config.status).toBe('valid')
      expect(session.inFlightCount).toBe(0)
    })

    it('protects subscriber errors from breaking configuration delivery', async () => {
      const mockTransport = {
        post: vi.fn().mockResolvedValue(createValidReply()),
      } as unknown as Transport

      const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

      // Throwing subscriber
      session.subscribe(() => {
        throw new Error('Exploding UI subscriber')
      })

      // Well-behaved subscriber
      let receivedConfig: any = null
      session.subscribe((config) => {
        receivedConfig = config
      })

      const config = await session.answer({ size: 'small' })
      expect(config.status).toBe('valid')
      expect(receivedConfig).toBe(config)
    })
  })

  // Item 2: Defensive hydration and ContractError with plain sentence
  describe('Contract mismatch defensive validation (Item 2)', () => {
    it('throws ContractError with cause when unknown feature index is encountered in domains', () => {
      const badReply = {
        ...createValidReply(),
        domains: [[999, [0]]],
      }
      expect(() => hydrateConfiguration(catalog, badReply as any)).toThrow(ContractError)
      try {
        hydrateConfiguration(catalog, badReply as any)
      } catch (err: any) {
        expect(err).toBeInstanceOf(ContractError)
        expect(err.message).toContain('the engine and this SDK may be out of step')
        expect(err.cause).toBeDefined()
      }
    })

    it('throws ContractError with cause when unknown option index is encountered', () => {
      const badReply = {
        ...createValidReply(),
        domains: [[0, [999]]],
      }
      expect(() => hydrateConfiguration(catalog, badReply as any)).toThrow(ContractError)
      try {
        hydrateConfiguration(catalog, badReply as any)
      } catch (err: any) {
        expect(err).toBeInstanceOf(ContractError)
        expect(err.message).toContain('the engine and this SDK may be out of step')
      }
    })

    it('throws ContractError when required reply members are missing', () => {
      // Missing status
      expect(() => hydrateConfiguration(catalog, { v: 1, ruleset_version: 'rv-123' } as any)).toThrow(ContractError)
      // Missing ruleset_version
      expect(() => hydrateConfiguration(catalog, { v: 1, status: 'valid' } as any)).toThrow(ContractError)
      // Missing domains on valid reply
      expect(() =>
        hydrateConfiguration(catalog, {
          v: 1,
          ruleset_version: 'rv-123',
          status: 'valid',
          complete: true,
          can_finalize: true,
        } as any)
      ).toThrow(ContractError)
    })

    it('ignores unknown extra members in reply without throwing (version skew forward compatibility)', () => {
      const replyWithExtra = {
        ...createValidReply(),
        future_new_feature: { foo: 'bar', count: 42 },
      }
      const config = hydrateConfiguration(catalog, replyWithExtra as any)
      expect(config.status).toBe('valid')
      expect((config.raw as any).future_new_feature).toEqual({ foo: 'bar', count: 42 })
    })

    it('degrades gracefully on unknown reason kinds, notice severities, and error codes', () => {
      // 1. Unknown reason kind
      const replyWithUnknownReason = {
        ...createValidReply(),
        domains: [[0, [0]]], // size: small available, large unavailable
        why: {
          entries: [
            {
              feature: 0,
              option: 1, // large
              kind: 'EXCLUDED_BY_FUTURE_ALGORITHM' as any,
              rule: 0,
            },
          ],
          truncated: false,
        },
      }
      const config = hydrateConfiguration(catalog, replyWithUnknownReason as any)
      const reasons = config.features['size']?.options['large']?.reasons
      expect(reasons).toBeDefined()
      expect(reasons?.[0]?.kind).toBe('EXCLUDED_BY_FUTURE_ALGORITHM')
      expect(reasons?.[0]?.message).toBeTruthy()

      // 2. Unknown notice severity
      const replyWithUnknownSeverity = {
        ...createValidReply(),
        notices: {
          entries: [
            {
              rule: 0,
              severity: 'super_critical' as any,
              message: 'Custom notice',
            },
          ],
          truncated: false,
        },
      }
      const configWithNotices = hydrateConfiguration(catalog, replyWithUnknownSeverity as any)
      expect(configWithNotices.notices[0]?.severity).toBe('super_critical')
      expect(configWithNotices.notices[0]?.message).toBe('Custom notice')

      // 3. Unknown error status or code degrades gracefully
      const replyWithUnknownError = {
        v: 1,
        ruleset_version: 'rv-123',
        status: 'error' as any,
        code: 'COMPLETELY_NEW_ENGINE_ERROR',
        message: 'Something new happened on server',
      }
      const configError = hydrateConfiguration(catalog, replyWithUnknownError as any)
      expect(configError.status).toBe('error')
    })
  })

  // Item 3: finish() / unfinish() / reset() validation
  describe('finish() / unfinish() / reset() validation (Item 3)', () => {
    it('throws InvalidAnswerError for unknown feature code in finish(), unfinish(), and reset(featureCode)', async () => {
      const mockTransport = {
        post: vi.fn().mockResolvedValue(createValidReply()),
      } as unknown as Transport

      const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

      await expect(session.finish('unknown_feature')).rejects.toThrow(InvalidAnswerError)
      await expect(session.unfinish('unknown_feature')).rejects.toThrow(InvalidAnswerError)
      await expect(session.reset('unknown_feature')).rejects.toThrow(InvalidAnswerError)
    })

    it('accepts valid feature codes in finish(), unfinish(), and reset(featureCode)', async () => {
      const mockTransport = {
        post: vi.fn().mockResolvedValue(createValidReply()),
      } as unknown as Transport

      const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

      await expect(session.finish('extras')).resolves.toBeDefined()
      expect(session.toRequest().finished).toEqual([2]) // extras index is 2

      await expect(session.unfinish('extras')).resolves.toBeDefined()
      expect(session.toRequest().finished).toBeUndefined()

      await session.answer({ size: 'small' })
      expect(session.toRequest().selections).toHaveLength(1)
      await expect(session.reset('size')).resolves.toBeDefined()
      expect(session.toRequest().selections).toHaveLength(0)

      // Full reset without argument
      await session.answer({ size: 'small' })
      await expect(session.reset()).resolves.toBeDefined()
      expect(session.toRequest().selections).toHaveLength(0)
    })
  })

  // Item 4: Abort listener cleanup
  describe('Abort listener leak prevention (Item 4)', () => {
    it('removes abort listener when answer settles, keeping listener count bounded across 1,000 calls', async () => {
      const mockTransport = {
        post: vi.fn().mockResolvedValue(createValidReply()),
      } as unknown as Transport

      const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

      // Custom counting signal
      class CountingAbortSignal extends EventTarget {
        listenerCount = 0
        aborted = false

        override addEventListener(type: string, callback: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions): void {
          if (type === 'abort') this.listenerCount++
          super.addEventListener(type, callback, options)
        }

        override removeEventListener(type: string, callback: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions): void {
          if (type === 'abort') this.listenerCount--
          super.removeEventListener(type, callback, options)
        }
      }

      const signal = new CountingAbortSignal() as unknown as AbortSignal & { listenerCount: number }

      for (let i = 0; i < 1000; i++) {
        await session.answer({ size: i % 2 === 0 ? 'small' : 'large' }, { signal })
      }

      // Assert listener count stays bounded (0 or <= 1 at rest) and never leaked to 1,000
      expect(signal.listenerCount).toBeLessThanOrEqual(1)
    })
  })
})
