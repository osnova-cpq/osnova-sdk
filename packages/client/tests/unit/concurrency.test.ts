import { describe, expect, it, vi } from 'vitest'
import sampleDoc from '../../../api-types/examples/catalog-document.json' with { type: 'json' }
import { Catalog } from '../../src/catalog'
import { Session } from '../../src/session'
import type { Transport } from '../../src/transport'

describe('Session concurrency and race guard (T018)', () => {
  const catalog = new Catalog(sampleDoc as any, 'rv-123', 'http://127.0.0.1:8789')

  it('guarantees monotonic delivery under 200 rapid answers with randomized latency', async () => {
    let inFlightCount = 0
    let maxInFlight = 0
    let lastDeliveredSeq = 0
    let staleDeliveries = 0
    let abortedCount = 0
    let postCount = 0

    const mockTransport = {
      post: vi.fn().mockImplementation(async (path: string, body: any, options?: { signal?: AbortSignal }) => {
        inFlightCount++
        if (inFlightCount > maxInFlight) maxInFlight = inFlightCount

        postCount++
        const currentSeq = postCount
        const delay = Math.floor(Math.random() * 25)

        return new Promise((resolve, reject) => {
          let settled = false
          const finish = (fn: () => void) => {
            if (settled) return
            settled = true
            inFlightCount--
            fn()
          }

          if (options?.signal?.aborted) {
            finish(() => {
              abortedCount++
              reject(new DOMException('Aborted', 'AbortError'))
            })
            return
          }

          const timer = setTimeout(() => {
            finish(() => {
              resolve({
                v: 1,
                ruleset_version: 'rv-123',
                status: 'valid',
                complete: true,
                can_finalize: true,
                domains: [],
                defaults_applied: [],
                notices: { entries: [], truncated: false },
                nested: [],
                _seq: currentSeq,
              })
            })
          }, delay)

          options?.signal?.addEventListener('abort', () => {
            clearTimeout(timer)
            finish(() => {
              abortedCount++
              reject(new DOMException('Aborted', 'AbortError'))
            })
          })
        })
      }),
    } as unknown as Transport

    const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })

    const deliveries: number[] = []
    session.subscribe((config) => {
      const seq = (config.raw as any)._seq ?? 0
      if (seq < lastDeliveredSeq) {
        staleDeliveries++
      }
      lastDeliveredSeq = seq
      deliveries.push(seq)
    })

    const options = ['small', 'large']
    const promises: Promise<any>[] = []

    for (let i = 1; i <= 200; i++) {
      const opt = options[i % options.length]
      // Add slight jitter between dispatches
      if (i % 5 === 0) {
        await new Promise((r) => setTimeout(r, 2))
      }
      promises.push(session.answer({ size: opt }))
    }

    await Promise.all(promises)

    // Wait for session to settle
    await new Promise((r) => setTimeout(r, 50))

    // Invariants
    expect(staleDeliveries).toBe(0)
    expect(abortedCount).toBeGreaterThan(0)
    expect(inFlightCount).toBe(0) // exactly 0 in flight at rest
    expect(session.configuration).not.toBeNull()
  })
})
