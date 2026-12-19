import { describe, expect, it, vi } from 'vitest'
import sampleDoc from '../../../api-types/examples/catalog-document.json' with { type: 'json' }
import { Catalog } from '../../src/catalog'
import { InvalidAnswerError } from '../../src/errors'
import { Session } from '../../src/session'
import type { Transport } from '../../src/transport'

describe('Session management (T017)', () => {
  const catalog = new Catalog(sampleDoc as any, 'rv-123', 'http://127.0.0.1:8789')

  it('builds canonical EvaluateRequest via toRequest()', () => {
    const mockTransport = {} as Transport
    const session = new Session(catalog, mockTransport, {
      region: 'EU',
      currency: 'EUR',
      quantity: 5,
    })

    const reqBefore = session.toRequest()
    expect(reqBefore.v).toBe(1)
    expect(reqBefore.ruleset_version).toBe('rv-123')
    expect(reqBefore.context.region).toBe('EU')
    expect(reqBefore.context.currency).toBe('EUR')
    expect(reqBefore.quantity).toBe(5)
    expect(reqBefore.selections).toEqual([])

    // Answer a feature
    session.setAnswer('size', 'small')
    const reqAfter = session.toRequest()
    expect(reqAfter.selections).toHaveLength(1)
    expect(reqAfter.selections[0]).toEqual([0, 0])
  })

  it('batches discrete answers in microtask', async () => {
    let callCount = 0
    const mockTransport = {
      post: vi.fn().mockImplementation(async () => {
        callCount++
        return {
          v: 1,
          ruleset_version: 'rv-123',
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

    // Fire two answers in same microtask
    const p1 = session.answer({ size: 'small' })
    const p2 = session.answer({ material: 'steel' })

    const [c1, c2] = await Promise.all([p1, p2])
    expect(c1).toBe(c2)
    expect(callCount).toBe(1)
    expect(session.toRequest().selections).toHaveLength(2)
  })

  it('supports finish and unfinish on multiple choice features', async () => {
    const mockTransport = {
      post: vi.fn().mockResolvedValue({
        v: 1,
        ruleset_version: 'rv-123',
        status: 'valid',
        complete: true,
        can_finalize: true,
        domains: [],
        defaults_applied: [],
        notices: { entries: [], truncated: false },
        nested: [],
      }),
    } as unknown as Transport

    const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })
    await session.finish('extras')
    expect(session.toRequest().finished).toEqual([2])

    await session.unfinish('extras')
    expect(session.toRequest().finished).toBeUndefined()
  })

  it('notifies subscribers on new configuration', async () => {
    const mockTransport = {
      post: vi.fn().mockResolvedValue({
        v: 1,
        ruleset_version: 'rv-123',
        status: 'valid',
        complete: true,
        can_finalize: true,
        domains: [],
        defaults_applied: [],
        notices: { entries: [], truncated: false },
        nested: [],
      }),
    } as unknown as Transport

    const session = new Session(catalog, mockTransport, { region: 'EU', currency: 'EUR' })
    const listener = vi.fn()
    const unsubscribe = session.subscribe(listener)

    await session.answer({ size: 'small' })
    expect(listener).toHaveBeenCalledTimes(1)

    unsubscribe()
    await session.answer({ size: 'large' })
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('sends want: ["domains", "price_trace"] when requested', () => {
    const mockTransport = {} as Transport
    const session = new Session(catalog, mockTransport, {
      region: 'EU',
      currency: 'EUR',
      want: ['domains', 'price_trace'],
    })

    expect(session.toRequest().want).toEqual(['domains', 'price_trace'])
  })

  it('supports bom in want independently of price', () => {
    const mockTransport = {} as Transport
    const session = new Session(catalog, mockTransport, {
      region: 'EU',
      currency: 'EUR',
      want: ['domains', 'bom'],
    })

    expect(session.toRequest().want).toEqual(['domains', 'bom'])
  })

  it('sends initialFinished with the first request, in one evaluation', async () => {
    const post = vi.fn().mockResolvedValue({
      v: 1,
      ruleset_version: 'rv-123',
      status: 'valid',
      complete: true,
      can_finalize: true,
      domains: [],
      defaults_applied: [],
      notices: { entries: [], truncated: false },
      nested: [],
    })
    const session = new Session(catalog, { post } as unknown as Transport, {
      region: 'EU',
      currency: 'EUR',
      initialAnswers: { extras: ['cover'] },
      initialFinished: ['extras'],
    })

    const config = await session.evaluate()

    expect(post).toHaveBeenCalledTimes(1)
    expect(post.mock.calls[0]![1].finished).toEqual([2])
    expect(config.features['extras']!.isFinished).toBe(true)
  })

  it('refuses an unknown code in initialFinished', () => {
    expect(
      () => new Session(catalog, {} as Transport, { region: 'EU', currency: 'EUR', initialFinished: ['nope'] }),
    ).toThrow(InvalidAnswerError)
  })
})

describe('leftEmpty (a d=1 link, feature 044)', () => {
  const catalog = new Catalog(sampleDoc as any, 'rv-123', 'http://127.0.0.1:8789')
  const reply = (hidden: number[]) => ({
    v: 1,
    ruleset_version: 'rv-123',
    status: 'valid',
    complete: false,
    can_finalize: false,
    domains: [],
    defaults_applied: [],
    notices: { entries: [], truncated: false },
    nested: [],
    hidden: { features: hidden, numbers: [] },
  })

  it('sends fill_defaults with the questions still left empty instead of apply_defaults', () => {
    const session = new Session(catalog, {} as Transport, {
      region: 'EU',
      currency: 'EUR',
      applyDefaults: true,
      leftEmpty: ['extras', 'gift'],
      initialAnswers: { size: 'large', material: 'steel' },
    })
    const req = session.toRequest()
    expect(req.fill_defaults).toBe(true)
    expect(req.left_empty).toEqual([2, 3])
    expect(req.apply_defaults).toBeUndefined()

    session.setAnswer('extras', ['cover'])
    expect(session.toRequest().left_empty).toEqual([3])
    session.setAnswer('extras', [])
    expect(session.toRequest().left_empty).toEqual([2, 3])
  })

  it('leaves out a question the last reply hid, so it takes its default once it shows', async () => {
    const transport = { post: vi.fn().mockResolvedValue(reply([3])) } as unknown as Transport
    const session = new Session(catalog, transport, { region: 'EU', currency: 'EUR', leftEmpty: ['extras', 'gift'] })
    await session.evaluate()
    expect(session.toRequest().left_empty).toEqual([2])
  })

  it('keeps apply_defaults without leftEmpty', () => {
    const req = new Session(catalog, {} as Transport, { region: 'EU', currency: 'EUR', applyDefaults: true }).toRequest()
    expect(req.apply_defaults).toBe(true)
    expect(req.fill_defaults).toBeUndefined()
    expect(req.left_empty).toBeUndefined()
  })
})
