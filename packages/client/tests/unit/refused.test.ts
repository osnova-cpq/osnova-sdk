import { describe, expect, it, vi } from 'vitest'
import sampleDoc from '../../../api-types/examples/catalog-document-numbers.json' with { type: 'json' }
import { Catalog } from '../../src/catalog'
import { HttpError } from '../../src/errors'
import { Session } from '../../src/session'
import type { Transport } from '../../src/transport'

describe('Refused answer isolation (T020)', () => {
  const catalog = new Catalog(sampleDoc as any, 'rv-numbers', 'http://127.0.0.1:8789')

  it('isolates refused number to question error and auto-resends without refused answer (rule 75)', async () => {
    let callCount = 0
    const mockTransport = {
      post: vi.fn().mockImplementation(async (path: string, body: any) => {
        callCount++
        // If request includes the invalid number (e.g. index 0 with value 9999), return NUMBER_OUT_OF_RANGE
        const numbers = body.numbers ?? []
        const hasBadNumber = numbers.some(([idx, val]: [number, number]) => val > 1000)

        if (hasBadNumber) {
          throw new HttpError(400, 'NUMBER_OUT_OF_RANGE', 'That number is outside what this question allows.', 'numbers[0]')
        }

        return {
          v: 1,
          ruleset_version: 'rv-numbers',
          status: 'valid',
          complete: true,
          can_finalize: true,
          domains: [],
          defaults_applied: [],
          notices: { entries: [], truncated: false },
          nested: [],
        }
      }),
    } as unknown as Transport

    const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

    const config = await session.answer({ width: 9999 })

    expect(config.status).toBe('valid')
    const widthNum = config.numbers['width']
    expect(widthNum).toBeDefined()
    expect(widthNum?.error).toBeDefined()
    expect(widthNum?.error?.code).toBe('NUMBER_OUT_OF_RANGE')
    expect(widthNum?.error?.message).toContain('outside what this question allows')

    // Called twice: 1st failed, 2nd auto-resent without refused answer
    expect(callCount).toBe(2)
  })

  it('sends set_aside_refused: true with leftEmpty and maps reply.refused in one request', async () => {
    const post = vi.fn().mockResolvedValue({
      v: 1,
      ruleset_version: 'rv-numbers',
      status: 'valid',
      complete: false,
      can_finalize: false,
      domains: [],
      defaults_applied: [],
      notices: { entries: [], truncated: false },
      nested: [],
      refused: { numbers: [[0, 'NUMBER_OUT_OF_RANGE']] },
    })
    const session = new Session(catalog, { post } as unknown as Transport, {
      region: 'EU',
      currency: 'EUR',
      leftEmpty: [],
    })

    const config = await session.answer({ width: 9999 })

    expect(post).toHaveBeenCalledTimes(1)
    expect(post.mock.calls[0]![1].fill_defaults).toBe(true)
    expect(post.mock.calls[0]![1].set_aside_refused).toBe(true)
    expect(config.numbers['width']?.error?.code).toBe('NUMBER_OUT_OF_RANGE')
  })
})
