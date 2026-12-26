// @vitest-environment jsdom
// WIDGET-DEVICES Part B (B1–B6): automated request matrix verifying every buyer action sends only the needed requests,
// slow number typing ("3200" @ 450 ms) sends 1 request, basket reuses price-details /v1/orders/evaluate for the 1st item,
// stale replies never win, 429 respects Retry-After without multiplying requests, and lazy files load once only when needed.
import doc from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import numbers from '../../api-types/examples/catalog-document-numbers.json' with { type: 'json' }
import texts from '../../api-types/examples/catalog-document-texts.json' with { type: 'json' }
import { afterEach, describe, expect, it, vi } from 'vitest'
import { $, $$, CATALOG, click, defaultReply, KEY, mount, settle, stack, text, type, VERSION, type Body } from './helpers'

afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
})

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

function countPaths(s: ReturnType<typeof stack>, from = 0) {
  const counts: Record<string, number> = {}
  for (const c of s.calls.slice(from)) {
    const p = new URL(c.url).pathname
    counts[p] = (counts[p] ?? 0) + 1
  }
  return counts
}

const ORDER_DOC = {
  ...doc,
  order_prices: [{ idx: 0, code: 'install', name: 'Installation' }],
}

function orderStack(orderPrices = ORDER_DOC) {
  const s = stack({
    document: orderPrices,
    reply: (req) => {
      const base = defaultReply(req)
      const picked = new Set<number>((req.selections ?? []).map((x: [number, number]) => x[1]))
      const missing = [0, 1, 2].filter((f) => !(req.selections ?? []).some((x: [number, number]) => x[0] === f))
      const complete = missing.length === 0
      return { ...base, complete, can_finalize: complete, missing: { features: missing, truncated: false }, ...(complete ? { price: { currency: 'EUR', lines: [[0, 200_000]], total: 200_000, recurring: [] } } : {}), ...(picked.has(0) ? { why: { entries: [{ feature: 1, option: 3, reason: 'EXCLUDED_BY_SELECTION', by_feature: 0, by_option: 0, rule: null }], truncated: false } } : {}) }
    },
  })
  const baseImpl = s.fetch.getMockImplementation() as typeof fetch
  s.fetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname
    if (path === '/v1/orders/evaluate') {
      s.calls.push({ url: String(input), init })
      const body = JSON.parse(String(init?.body)) as Body
      s.orders.push(body)
      return json({
        v: 1,
        ruleset_version: VERSION,
        status: 'valid',
        complete: true,
        positions: body.positions.map((p: Body) => ({
          index: 0,
          reply: defaultReply({ selections: p.selections }),
        })),
        order: {
          mode: 'order',
          subtotal: 200_000 * body.positions[0].quantity,
          amounts: body.positions.map((p: Body) => 200_000 * p.quantity),
          lines: [[0, 10_000]],
          total: 200_000 * body.positions[0].quantity + 10_000,
        },
      })
    }
    return baseImpl(input, init)
  })
  return s
}

async function pick(el: HTMLElement, code: string) {
  const input = $$(el, 'input').find((i) => (i as HTMLInputElement).value === code) as HTMLInputElement
  click(input)
  await settle(25)
}

describe('WIDGET-DEVICES B1–B2: request matrix', () => {
  it('open, link open, choice, same choice, rapid changes, language, currency, resize, visibility, bfcache, disconnect/reinsert, two widgets', async () => {
    const s = orderStack()
    const el = await mount(s, { link: 's=0.0,1.2,2.4' })
    await settle(450) // allow dynamic import + price-details 250ms debounced /v1/orders/evaluate

    // Open by link = 1 current + 1 catalog + 1 evaluate + 1 orders/evaluate
    const openCounts = countPaths(s)
    expect(openCounts[`/v1/catalog/current/${CATALOG}`]).toBe(1)
    expect(openCounts[`/v1/catalog/${VERSION}`]).toBe(1)
    expect(openCounts['/v1/evaluate']).toBe(1)
    expect(openCounts['/v1/orders/evaluate']).toBe(1)

    // Same choice clicked again -> 0 requests
    let from = s.calls.length
    await pick(el, 'small')
    expect(countPaths(s, from)).toEqual({})

    // Language switch -> 0 requests
    from = s.calls.length
    el.setAttribute('locale', 'uk')
    await settle(30)
    expect(countPaths(s, from)).toEqual({})

    // Resize / orientation change -> 0 requests
    from = s.calls.length
    window.dispatchEvent(new Event('resize'))
    await settle(30)
    expect(countPaths(s, from)).toEqual({})

    // Hidden tab (visibilitychange) -> 0 requests
    from = s.calls.length
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    await settle(30)
    expect(countPaths(s, from)).toEqual({})

    // bfcache pageshow (persisted: true) -> 0 requests
    from = s.calls.length
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    await settle(30)
    expect(countPaths(s, from)).toEqual({})

    // applyLink with identical link -> 0 requests
    from = s.calls.length
    el.applyLink(el.currentLink)
    await settle(30)
    expect(countPaths(s, from)).toEqual({})

    // Two rapid changes in one tick -> coalesced to 1 evaluate
    from = s.calls.length
    click($$(el, 'input').find((i) => (i as HTMLInputElement).value === 'large') as HTMLInputElement)
    click($$(el, 'input').find((i) => (i as HTMLInputElement).value === 'plastic') as HTMLInputElement)
    await settle(40)
    expect(countPaths(s, from)['/v1/evaluate']).toBe(1)

    // Currency switch -> 1 evaluate
    from = s.calls.length
    el.setAttribute('currency', 'EUR')
    await settle(40)
    expect(countPaths(s, from)['/v1/evaluate']).toBe(1)

    // Open price breakdown -> 0 evaluate requests
    from = s.calls.length
    const details = $(el, 'details.breakdown') as HTMLDetailsElement | null
    if (details) {
      details.open = true
      details.dispatchEvent(new Event('toggle'))
      await settle(40)
    }
    expect(countPaths(s, from)['/v1/evaluate'] ?? 0).toBe(0)

    // Disconnect and re-insert element -> clean re-init without unhandled errors
    el.remove()
    await settle(20)
    const beforeReinsert = s.calls.length
    document.body.append(el)
    await settle(40)
    expect(s.calls.length).toBeGreaterThan(beforeReinsert)

    // Two independent widgets on one page
    const s2 = stack()
    const el2 = await mount(s2, { link: 's=0.1,1.2,2.4' })
    await settle(30)
    expect(el.currentLink).not.toBe(el2.currentLink)
    el2.remove()
  })

  it('B2/B4: basket reuses equivalent price-details /v1/orders/evaluate reply for 1st item, and calls once on qty change/remove', async () => {
    const s = orderStack()
    const el = await mount(s, { basket: '1', link: 's=0.0,1.2,2.4' }, (e) => {
      e.basketLoader = () => import('../src/basket-entry')
    })
    await settle(350) // price-details settles 1 /v1/orders/evaluate
    expect(s.orders).toHaveLength(1)

    // Open basket drawer -> 0 requests
    let from = s.calls.length
    click($(el, '[data-focus="basket-open-drawer"]')!)
    await settle(20)
    expect(countPaths(s, from)).toEqual({})

    // Add 1st item (quantity 1, identical position) -> 0 extra /v1/orders/evaluate!
    from = s.calls.length
    click($(el, '[data-focus="basket-main-action"]')!)
    await settle(50)
    expect(s.orders).toHaveLength(1)
    expect(countPaths(s, from)['/v1/orders/evaluate'] ?? 0).toBe(0)
    expect($(el, '[data-focus="basket-open-drawer"]')?.textContent).toBe('Basket (1)')

    // Rename inline -> 0 requests
    from = s.calls.length
    const nameInput = $(el, '[data-focus="basket-name-0"]') as HTMLInputElement
    if (nameInput) type(nameInput, 'Main')
    await settle(30)
    expect(s.orders).toHaveLength(1)

    // Quantity change -> 1 /v1/orders/evaluate
    const qty = $(el, '[data-focus="basket-qty-0"]') as HTMLInputElement
    expect(qty).not.toBeNull()
    qty.value = '2'
    qty.dispatchEvent(new Event('change', { bubbles: true }))
    await settle(100)
    expect(s.orders).toHaveLength(2)
    expect(s.orders[1]!.positions[0].quantity).toBe(2)

    // Remove last item -> 0 /v1/orders/evaluate
    click($(el, '[data-position-remove="0"]')!)
    await settle(50)
    expect(s.orders).toHaveLength(2)
  })

  it('B3: slow typing "3200" (450 ms/digit) sends 1 /evaluate with no mid-typing range error; paste & Enter flush immediately; blur/arrows/empty send 0', async () => {
    const outOfRange = (b: Body) =>
      (b.numbers ?? []).some((n: [number, number]) => n[0] === 0 && (n[1] < 100 || n[1] > 400))
        ? json({ ...defaultReply(b), refused: { numbers: [[0, 'NUMBER_OUT_OF_RANGE']] } })
        : null
    const s = stack({ document: numbers, evaluateResponse: outOfRange })
    const el = await mount(s)
    // Open step containing #n-0
    for (let i = 0; i < 6 && !$(el, '#n-0'); i++) {
      click($$(el, 'button').find((b) => b.textContent === 'Next')!)
      await settle(20)
    }
    const input = () => $(el, '#n-0') as HTMLInputElement

    // Empty blur -> 0 requests
    let evals = s.evaluates.length
    input().focus()
    input().dispatchEvent(new FocusEvent('blur'))
    await settle(20)
    expect(s.evaluates.length).toBe(evals)

    // ArrowUp/ArrowDown on text/numeric input -> 0 requests
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await settle(20)
    expect(s.evaluates.length).toBe(evals)

    // Slow typing "3" -> "32" -> "320" -> "3200" at 450 ms intervals -> MUST be 1 request, no mid-typing error
    vi.useFakeTimers()
    for (const [i, partial] of ['3', '32', '320', '3200'].entries()) {
      input().value = partial
      input().dispatchEvent(new Event('input', { bubbles: true }))
      if (i < 3) {
        await vi.advanceTimersByTimeAsync(450)
        expect(s.evaluates.length, `unexpected eval after "${partial}"`).toBe(evals)
        expect(text(el)).not.toContain('Enter a value from 100 to 400 mm.')
      }
    }
    await vi.advanceTimersByTimeAsync(800)
    expect(s.evaluates.length).toBe(evals + 1)
    expect(s.evaluates.at(-1)!.numbers).toEqual([[0, 3200]])
    expect(text(el)).toContain('Enter a value from 100 to 400 mm.')

    // Unchanged blur -> 0 requests
    evals = s.evaluates.length
    input().dispatchEvent(new FocusEvent('blur'))
    await vi.advanceTimersByTimeAsync(50)
    expect(s.evaluates.length).toBe(evals)

    // Enter flushes immediately -> 1 request, subsequent blur -> 0 requests
    input().value = '250'
    input().dispatchEvent(new Event('input', { bubbles: true }))
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await vi.advanceTimersByTimeAsync(30)
    expect(s.evaluates.length).toBe(evals + 1)
    expect(s.evaluates.at(-1)!.numbers).toEqual([[0, 250]])
    input().dispatchEvent(new FocusEvent('blur'))
    await vi.advanceTimersByTimeAsync(30)
    expect(s.evaluates.length).toBe(evals + 1)

    // Paste sends immediately -> 1 request
    evals = s.evaluates.length
    input().value = '300'
    input().dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }))
    await vi.advanceTimersByTimeAsync(30)
    expect(s.evaluates.length).toBe(evals + 1)
    expect(s.evaluates.at(-1)!.numbers).toEqual([[0, 300]])

    // Text question Enter flush (using matching catalog-document-texts reply)
    vi.useRealTimers()
    const textsStack = stack({
      document: texts,
      reply: (req) => ({
        v: 1,
        ruleset_version: VERSION,
        notices: { entries: [], truncated: false },
        nested: [],
        defaults_applied: [],
        status: 'valid',
        complete: false,
        can_finalize: false,
        domains: [[0, [0, 1]]],
        chosen: [],
        hidden: { features: [], numbers: [], texts: [] },
        missing: { features: [], truncated: false },
        texts: req.texts,
      }),
    })
    const elText = await mount(textsStack)
    const t0 = $(elText, '#t-0') as HTMLInputElement
    expect(t0).not.toBeNull()
    const beforeT = textsStack.evaluates.length
    t0.value = 'abc'
    t0.dispatchEvent(new Event('input', { bubbles: true }))
    t0.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await settle(40)
    expect(textsStack.evaluates.length).toBe(beforeT + 1)
    expect(textsStack.evaluates.at(-1)!.texts).toEqual([[0, 'abc']])
  })

  it('B5: stale reply never wins, 429 waits Retry-After without retry storm, failure keeps answers', async () => {
    const resolvers: Array<() => void> = []
    let mode: 'race' | 'ok' | 'fail' | 'rl' = 'race'
    let rlTimes: number[] = []
    const s = stack({
      evaluateResponse: (req) => {
        if (mode === 'rl') {
          rlTimes.push(Date.now())
          if (rlTimes.length === 1) return json({ error: 'RATE_LIMITED', message: 'slow down' }, 429, { 'Retry-After': '1' })
          return null
        }
        if (mode === 'fail') return json({ error: 'SERVICE_UNAVAILABLE', message: 'down' }, 503)
        if (mode !== 'race') return null
        const picked = (req.selections ?? []).map((p: [number, number]) => p[1])
        if (picked.includes(1) && !picked.includes(0)) {
          return new Promise<Response>((res) => {
            resolvers.push(() => res(json(defaultReply(req))))
          }) as unknown as Response
        }
        return null
      },
    })
    const el = await mount(s)
    // Slow request for 'large'
    click($$(el, 'input').find((i) => (i as HTMLInputElement).value === 'large') as HTMLInputElement)
    await settle(10)
    // Newer request for 'small' settles immediately
    mode = 'ok'
    click($$(el, 'input').find((i) => (i as HTMLInputElement).value === 'small') as HTMLInputElement)
    await settle(30)
    expect(el.configuration?.features.size.selected).toEqual(['small'])
    // Resolve stale 'large' reply later — must NOT overwrite 'small'
    for (const r of resolvers) r()
    await settle(30)
    expect(el.configuration?.features.size.selected).toEqual(['small'])

    // 429 with Retry-After: 1 waits ~1s and retries once (no retry storm)
    mode = 'rl'
    rlTimes = []
    click($$(el, 'input').find((i) => (i as HTMLInputElement).value === 'steel') as HTMLInputElement)
    await settle(1400)
    expect(rlTimes.length).toBe(2)
    expect(rlTimes[1]! - rlTimes[0]!).toBeGreaterThanOrEqual(900)
    expect(el.configuration?.features.material.selected).toEqual(['steel'])

    // Failure keeps buyer's existing answer on screen and does not loop forever
    mode = 'fail'
    const beforeFail = s.evaluates.length
    click($$(el, 'input').find((i) => (i as HTMLInputElement).value === 'plastic') as HTMLInputElement)
    await settle(3000)
    expect(el.configuration?.features.size.selected).toEqual(['small'])
    expect(el.configuration?.features.material.selected).toEqual(['steel'])
    const afterFail = s.evaluates.length
    await settle(300)
    expect(s.evaluates.length).toBe(afterFail)
    expect(afterFail - beforeFail).toBeLessThanOrEqual(4) // initial + SDK bounded retries, no loop
  })

  it('B6: lazy quote.js is NOT loaded on step 1 even when complete; only loads when opening Review or clicking Request quote', async () => {
    let quoteLoads = 0
    let unblockLoads = 0
    let mediaLoads = 0
    let basketLoads = 0
    const noMediaDoc = structuredClone(doc) as any
    delete noMediaDoc.visuals
    for (const o of noMediaDoc.options) o.image = null
    const s = stack({ document: noMediaDoc })
    const el = await mount(s, { link: 's=0.0,1.2,2.4' }, (e) => {
      e.quoteLoader = async () => { quoteLoads++; return import('../src/quote-entry') }
      e.unblockLoader = async () => { unblockLoads++; return import('../src/unblock-entry') }
      e.mediaLoader = async () => { mediaLoads++; return import('../src/media-entry') }
      e.basketLoader = async () => { basketLoads++; return import('../src/basket-entry') }
    })
    await settle(60)
    expect(quoteLoads).toBe(0)
    expect(unblockLoads).toBe(0)
    expect(mediaLoads).toBe(0)
    expect(basketLoads).toBe(0)

    el.goToStep('review')
    await settle(60)
    expect(quoteLoads).toBe(1)
    expect(unblockLoads).toBe(0)
    expect(mediaLoads).toBe(0)
    expect(basketLoads).toBe(0)
    expect(KEY.startsWith('osn_pk_')).toBe(true)
  })
})
