import { describe, expect, it, vi } from 'vitest'
import sampleDoc from '../../../api-types/examples/catalog-document.json' with { type: 'json' }
import { Catalog } from '../../src/catalog'
import { AbortError } from '../../src/errors'
import { Session } from '../../src/session'
import type { Transport } from '../../src/transport'

const reply = () => ({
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

const catalog = new Catalog(sampleDoc as any, 'rv-123', 'http://127.0.0.1:8789')
const make = () => {
  const post = vi.fn().mockImplementation(async () => reply())
  const session = new Session(catalog, { post } as unknown as Transport, { region: 'EU', currency: 'EUR' })
  return { post, session }
}

// Settled-ness without awaiting forever: race against a timer so a hanging promise fails the test instead of the run.
const settle = (p: Promise<unknown>) =>
  Promise.race([
    p.then(
      () => ({ state: 'resolved' as const }),
      (error: unknown) => ({ state: 'rejected' as const, error })
    ),
    new Promise<{ state: 'hanging' }>((r) => setTimeout(() => r({ state: 'hanging' }), 300)),
  ])

describe('F6: a throw before the evaluation settles every waiter of the batch', () => {
  it('debounced batch: all callers reject with the error, none hangs', async () => {
    const { session } = make()
    vi.spyOn(session, 'setAnswer').mockImplementation(() => {
      throw new Error('boom before evaluate')
    })
    const p1 = settle(session.answer({ size: 'small' }, { debounceMs: 10 }))
    const p2 = settle(session.answer({ material: 'steel' }, { debounceMs: 10 }))
    const [r1, r2] = await Promise.all([p1, p2])
    expect(r1.state).toBe('rejected')
    expect(r2.state).toBe('rejected')
    expect((r1 as any).error.message).toContain('boom before evaluate')
  })

  it('microtask batch: all callers reject with the error, none hangs', async () => {
    const { session } = make()
    vi.spyOn(session, 'setAnswer').mockImplementation(() => {
      throw new Error('boom before evaluate')
    })
    const [r1, r2] = await Promise.all([settle(session.answer({ size: 'small' })), settle(session.answer({ material: 'steel' }))])
    expect(r1.state).toBe('rejected')
    expect(r2.state).toBe('rejected')
  })

  it('evaluate() itself throwing synchronously rejects the debounced waiters', async () => {
    const { session } = make()
    vi.spyOn(session, 'evaluate').mockImplementation(() => {
      throw new Error('sync evaluate failure')
    })
    const r = await settle(session.answer({ size: 'small' }, { debounceMs: 10 }))
    expect(r.state).toBe('rejected')
  })

  it('a destroyed session between the call and the timer rejects instead of hanging', async () => {
    const { session } = make()
    const p = settle(session.answer({ size: 'small' }, { debounceMs: 10 }))
    session.destroy()
    expect((await p).state).toBe('rejected')
  })
})

describe('F7: abort stops waiting, it does not withdraw answers', () => {
  it('an aborted debounced waiter rejects with AbortError and its answer is still sent by the next evaluation', async () => {
    const { session, post } = make()
    const ctl = new AbortController()
    const aborted = settle(session.answer({ size: 'small' }, { debounceMs: 30, signal: ctl.signal }))
    ctl.abort()
    const r = await aborted
    expect(r.state).toBe('rejected')
    expect((r as any).error).toBeInstanceOf(AbortError)

    await session.answer({ material: 'steel' })
    const body = post.mock.calls.at(-1)![1]
    expect(body.selections).toHaveLength(2)
  })

  it('with only aborted waiters the debounce still evaluates and the answer stays in the session request', async () => {
    const { session, post } = make()
    const ctl = new AbortController()
    const aborted = settle(session.answer({ size: 'small' }, { debounceMs: 10, signal: ctl.signal }))
    ctl.abort()
    expect((await aborted).state).toBe('rejected')
    await new Promise((r) => setTimeout(r, 60))
    expect(post).toHaveBeenCalledTimes(1)
    expect(session.toRequest().selections).toHaveLength(1)
  })

  it('an aborted non-debounced waiter keeps its answer too', async () => {
    const { session } = make()
    const ctl = new AbortController()
    const aborted = settle(session.answer({ size: 'small' }, { signal: ctl.signal }))
    ctl.abort()
    expect(((await aborted) as any).error).toBeInstanceOf(AbortError)
    expect(session.toRequest().selections).toHaveLength(1)
  })
})

describe('an abort while the request is on the wire rejects that caller only', () => {
  // replies only when told to, so the abort lands after the request was sent
  const held = () => {
    const replies: (() => void)[] = []
    const post = vi.fn().mockImplementation(() => new Promise((resolve) => replies.push(() => resolve(reply()))))
    const session = new Session(catalog, { post } as unknown as Transport, { region: 'EU', currency: 'EUR' })
    return { post, session, replies }
  }

  it.each([
    ['answer()', {}],
    ['a debounced answer()', { debounceMs: 5 }],
  ])('%s: rejects with AbortError at once, the other caller and the session get the reply', async (_name, options) => {
    const { post, session, replies } = held()
    const ctl = new AbortController()
    const removed = vi.spyOn(ctl.signal, 'removeEventListener')
    const aborted = settle(session.answer({ size: 'small' }, { ...options, signal: ctl.signal }))
    const other = settle(session.answer({ material: 'steel' }, options))
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1))

    ctl.abort()
    const r = await aborted
    expect(r.state).toBe('rejected')
    expect((r as any).error).toBeInstanceOf(AbortError)
    expect(removed).toHaveBeenCalledTimes(1)
    expect(post.mock.calls[0]![2].signal.aborted).toBe(false)

    replies[0]!()
    expect((await other).state).toBe('resolved')
    expect(session.configuration).not.toBeNull()
    expect(session.toRequest().selections).toHaveLength(2)
  })

  it('a debounced answer() that a later plain answer() took along', async () => {
    const { post, session } = held()
    const ctl = new AbortController()
    const aborted = settle(session.answer({ size: 'small' }, { debounceMs: 1000, signal: ctl.signal }))
    void session.answer({ material: 'steel' })
    ctl.abort() // moved to the microtask batch, not sent yet
    expect(((await aborted) as any).error).toBeInstanceOf(AbortError)
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1))
  })

  it('an answer() superseded by a newer one, aborted while it waits for the newer reply', async () => {
    const { post, session, replies } = held()
    const ctl = new AbortController()
    const aborted = settle(session.answer({ size: 'small' }, { signal: ctl.signal }))
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    const newer = settle(session.answer({ material: 'steel' }))
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2))
    ctl.abort()
    expect(((await aborted) as any).error).toBeInstanceOf(AbortError)
    replies[1]!()
    expect((await newer).state).toBe('resolved')
  })
})
