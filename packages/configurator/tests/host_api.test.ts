// @vitest-environment jsdom
// B4: osnova-exchange event (never leaking keys), goToStep/goToQuestion navigation, live applyLink / link attribute updates without restart.
import { afterEach, describe, expect, it, vi } from 'vitest'
import doc from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import { $, click, KEY, mount, settle, stack, VERSION } from './helpers'
import type { OsnovaExchangeDetail } from '../src/events'

const STEPPED = {
  ...doc,
  layout: {
    steps: [
      { id: 's1', title: 'Size', help: null, default_view: null, sections: [{ id: 'sec1', title: '', help: null, groups: [{ id: 'g1', title: '', help: null, features: [{ feature_idx: 0, control: null }] }] }] },
      { id: 's2', title: 'Material', help: null, default_view: null, sections: [{ id: 'sec2', title: '', help: null, groups: [{ id: 'g2', title: '', help: null, features: [{ feature_idx: 1, control: null }] }] }] },
    ],
  },
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

afterEach(() => {
  document.body.replaceChildren()
})

describe('Host API (B4)', () => {
  it('emits osnova-exchange on success and error with requestId and durationMs, never leaking the API key', async () => {
    const exchanges: OsnovaExchangeDetail[] = []
    let fail = false
    const s = stack({
      document: STEPPED,
      evaluateResponse: () => (fail ? json({ error: 'RATE_LIMITED', message: 'slow' }, 400, { 'x-request-id': 'req-err-1' }) : null),
    })
    const orig = s.fetch.getMockImplementation() as typeof fetch
    s.fetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await orig(input, init)
      if (new URL(String(input)).pathname === '/v1/evaluate' && res.ok) {
        const body = await res.text()
        return new Response(body, { status: res.status, headers: { 'content-type': 'application/json', 'x-request-id': 'req-ok-1' } })
      }
      return res
    })

    const el = await mount(s, {}, (e) => e.addEventListener('osnova-exchange', (ev: Event) => exchanges.push((ev as CustomEvent<OsnovaExchangeDetail>).detail)))
    expect(exchanges.length).toBeGreaterThanOrEqual(1)
    const ok = exchanges.at(-1)!
    expect(ok.status).toBe(200)
    expect(ok.error).toBeNull()
    expect(ok.requestId).toBe('req-ok-1')
    expect(ok.durationMs).toBeGreaterThanOrEqual(0)
    expect(ok.request).toHaveProperty('ruleset_version', VERSION)
    expect(ok.reply).toBeTruthy()
    expect(el.lastExchange).toEqual(ok)
    expect(JSON.stringify(ok)).not.toContain(KEY)

    fail = true
    click($(el, 'input[value="small"]')!)
    await settle(40)
    const err = exchanges.at(-1)!
    expect(err.status).toBe(400)
    expect(err.error).toBe('RATE_LIMITED')
    expect(err.requestId).toBe('req-err-1')
    expect(err.reply).toBeNull()
    expect(JSON.stringify(err)).not.toContain(KEY)
  })

  it('navigates via goToStep and goToQuestion and reports currentStep', async () => {
    const el = await mount(stack({ document: STEPPED }))
    expect(el.currentStep).toBe('s1')
    expect(el.goToStep('missing')).toBe(false)
    expect(el.goToStep('s2')).toBe(true)
    expect(el.currentStep).toBe('s2')
    expect($(el, 'input[value="steel"]')).not.toBeNull()

    expect(el.goToQuestion('no_such')).toBe(false)
    expect(el.goToQuestion('size')).toBe(true)
    expect(el.currentStep).toBe('s1')
    expect(el.goToStep('review')).toBe(true)
    expect(el.currentStep).toBe('review')
  })

  it('applies live link updates without restarting or re-fetching the catalog, and is a no-op for currentLink', async () => {
    const s = stack({ document: STEPPED })
    const el = await mount(s)
    const catCallsAfterMount = s.calls.filter((c) => new URL(c.url).pathname.includes('/v1/catalog')).length
    const evalsAfterMount = s.evaluates.length

    // No-op when given currentLink
    el.applyLink(el.currentLink)
    await settle(20)
    expect(s.evaluates.length).toBe(evalsAfterMount)

    // Step-only change to review sends 0 evaluate requests and 0 catalog requests
    const p = new URLSearchParams(el.currentLink)
    p.set('st', 'review')
    el.applyLink(p.toString())
    await settle(20)
    expect(el.currentStep).toBe('review')
    expect(s.evaluates.length).toBe(evalsAfterMount)
    expect(s.calls.filter((c) => new URL(c.url).pathname.includes('/v1/catalog')).length).toBe(catCallsAfterMount)

    // Back/Forward answer change via `link` attribute updates session without re-fetching catalog
    el.setAttribute('link', `v=${VERSION}&s=0.1,1.2&st=s2`)
    await settle(40)
    expect(s.calls.filter((c) => new URL(c.url).pathname.includes('/v1/catalog')).length).toBe(catCallsAfterMount)
    expect(s.evaluates.at(-1)?.selections).toEqual(expect.arrayContaining([[0, 1], [1, 2]]))
    expect(el.currentStep).toBe('s2')
  })

  it('supports upgrade-safe custom fetch and refresh() to swap transport (e.g., dealer pricing) keeping answers', async () => {
    const publicStack = stack({ document: STEPPED })
    const el = await mount(publicStack)
    click($(el, 'input[value="small"]')!)
    await settle(40)
    expect(el.configuration?.features.size?.selected).toContain('small')
    expect(el.configuration?.price).toBeNull()

    const dealerCalls: { url: string; init: RequestInit | undefined }[] = []
    const dealerFetch: typeof fetch = vi.fn(async (input, init) => {
      dealerCalls.push({ url: String(input), init })
      return json({
        v: 1,
        ruleset_version: VERSION,
        status: 'valid',
        complete: true,
        can_finalize: true,
        domains: [[0, [0, 1]], [1, [2, 3]], [2, [4, 5, 6]], [3, [7, 8]]],
        chosen: [],
        defaults_applied: [],
        notices: { entries: [], truncated: false },
        nested: [],
        hidden: { features: [], numbers: [] },
        missing: { features: [], truncated: false },
        price: { currency: 'EUR', lines: [[0, 90_000]], total: 90_000, recommended: { lines: [[0, 120_000]], total: 120_000 }, recurring: [] },
      })
    })
    el.fetch = dealerFetch
    el.refresh()
    await settle(40)
    expect(dealerCalls).toHaveLength(1)
    expect(dealerCalls[0]!.init?.credentials).toBe('omit')
    expect(dealerCalls[0]!.init?.referrerPolicy).toBe('no-referrer')
    expect(JSON.parse(String(dealerCalls[0]!.init?.body)).selections).toEqual([[0, 0]])
    expect(el.shadowRoot!.textContent).toContain('Your price')
    expect(el.shadowRoot!.textContent).toContain('Recommended retail price')
    expect(JSON.stringify(el.lastExchange)).not.toContain(KEY)
    expect(JSON.stringify(el.lastExchange)).not.toContain('Authorization')
  })

  it('projects host light-DOM content into header, before-questions, after-questions, and actions slots (B6)', async () => {
    const el = await mount(stack({ document: STEPPED }), {}, (e) => {
      for (const name of ['header', 'before-questions', 'after-questions', 'actions']) {
        const div = document.createElement('div')
        div.slot = name
        div.textContent = `slot:${name}`
        e.append(div)
      }
    })
    for (const name of ['header', 'before-questions', 'after-questions', 'actions']) {
      const slot = el.shadowRoot!.querySelector(`slot[name="${name}"]`) as HTMLSlotElement | null
      expect(slot, name).not.toBeNull()
      expect(slot!.assignedNodes().map((n) => n.textContent)).toEqual([`slot:${name}`])
    }
  })

  it('clears previous price, recommended price and lastExchange immediately on refresh() so another person never sees them', async () => {
    const dealerReply = () =>
      json({
        v: 1,
        ruleset_version: VERSION,
        status: 'valid',
        complete: true,
        can_finalize: true,
        domains: [[0, [0, 1]], [1, [2, 3]], [2, [4, 5, 6]], [3, [7, 8]]],
        chosen: [],
        defaults_applied: [],
        notices: { entries: [], truncated: false },
        nested: [],
        hidden: { features: [], numbers: [] },
        missing: { features: [], truncated: false },
        price: { currency: 'EUR', lines: [[0, 77_700]], total: 77_700, recommended: { lines: [[0, 120_000]], total: 120_000 }, recurring: [] },
      })
    const el = await mount(stack({ document: STEPPED, evaluateResponse: dealerReply }))
    await settle(40)
    expect(el.shadowRoot!.textContent).toContain('Your price')
    expect(el.shadowRoot!.textContent).toContain('777')
    expect(el.lastExchange).not.toBeNull()

    // Swap to a fetch that stays pending (simulating sign-out / switching user)
    let resolveNext!: (r: Response) => void
    el.fetch = vi.fn(() => new Promise<Response>((res) => { resolveNext = res }))
    el.refresh()
    expect(el.configuration?.price).toBeNull()
    expect(el.lastExchange).toBeNull()
    expect(el.shadowRoot!.textContent).not.toContain('777')
    expect(el.shadowRoot!.textContent).not.toContain('Your price')
    expect(el.shadowRoot!.textContent).not.toContain('Recommended retail price')

    // Even if the next request fails, the previous person's prices stay cleared
    resolveNext(json({ error: 'UNAUTHENTICATED' }, 401))
    await settle(40)
    expect(el.configuration?.price).toBeNull()
    expect(el.shadowRoot!.textContent).not.toContain('777')
    expect(el.shadowRoot!.textContent).not.toContain('Your price')
  })

  it('clears previous basket total immediately on refresh() when basket has items', async () => {
    const s = stack({
      document: STEPPED,
      evaluateResponse: () =>
        json({
          v: 1,
          ruleset_version: VERSION,
          status: 'valid',
          complete: true,
          can_finalize: true,
          domains: [[0, [0, 1]], [1, [2, 3]], [2, [4, 5, 6]], [3, [7, 8]]],
          chosen: [[0, [0]], [1, [2]], [2, [4]], [3, [7]]],
          defaults_applied: [],
          notices: { entries: [], truncated: false },
          nested: [],
          hidden: { features: [], numbers: [] },
          missing: { features: [], truncated: false },
          price: { currency: 'EUR', lines: [[0, 50_000]], total: 50_000, recurring: [] },
        }),
    })
    const el = await mount(s, { basket: '1' }, (e) => { e.basketLoader = () => import('../src/basket') })
    await settle(60)
    click($(el, '[data-focus="basket-main-action"]')!)
    await settle(60)
    const totals: (string | null)[] = []
    el.addEventListener('osnova-basket-change', (ev: Event) => {
      totals.push((ev as CustomEvent<{ total: { minor: string } | null }>).detail.total?.minor ?? null)
    })
    let resolveOrders!: (r: Response) => void
    el.fetch = vi.fn((input) => {
      if (String(input).includes('/v1/orders/evaluate')) return new Promise<Response>((res) => { resolveOrders = res })
      return Promise.resolve(json({
        v: 1,
        ruleset_version: VERSION,
        status: 'valid',
        complete: true,
        can_finalize: true,
        domains: [[0, [0, 1]], [1, [2, 3]], [2, [4, 5, 6]], [3, [7, 8]]],
        chosen: [[0, [0]], [1, [2]], [2, [4]], [3, [7]]],
        defaults_applied: [],
        notices: { entries: [], truncated: false },
        nested: [],
        hidden: { features: [], numbers: [] },
        missing: { features: [], truncated: false },
        price: { currency: 'EUR', lines: [[0, 40_000]], total: 40_000, recurring: [] },
      }))
    })
    el.refresh()
    expect(totals[0]).toBeNull()
    resolveOrders!(json({ v: 1, ruleset_version: VERSION, positions: [], order: { subtotal: 40_000, lines: [], total: 40_000 } }))
    await settle(40)
  })
})
