// @vitest-environment jsdom
// B1: Responsive layout at 320, 360, 768, 1024, and 1366 px; wide scroll-arrow stepper, narrow mobile step sheet,
// sticky phone price bar with "excl. services" / «без послуг», and visualViewport phone keyboard handling.
import { afterEach, describe, expect, it, vi } from 'vitest'
import doc from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import { $, $$, click, mount, settle, stack, text, VERSION } from './helpers'

const ORDER_DOC = {
  ...doc,
  price_tax: 'included',
  order_prices: [{ idx: 0, code: 'delivery', name: 'Delivery' }],
  layout: {
    steps: [
      { id: 's1', title: 'Size', help: null, default_view: null, sections: [{ id: 'sec1', title: '', help: null, groups: [{ id: 'g1', title: '', help: null, features: [{ feature_idx: 0, control: null }] }] }] },
      { id: 's2', title: 'Material & extras', help: null, default_view: null, sections: [{ id: 'sec2', title: '', help: null, groups: [{ id: 'g2', title: '', help: null, features: [{ feature_idx: 1, control: null }, { feature_idx: 2, control: null }] }] }] },
    ],
  },
}

// every observer hears of a resize, as in a browser: the element and its picture panel each have one
let observers: (() => void)[] = []
const origRO = globalThis.ResizeObserver

function setWidth(el: HTMLElement, width: number) {
  const root = el.shadowRoot!.querySelector('.root') as HTMLElement
  Object.defineProperty(root, 'clientWidth', { configurable: true, get: () => width })
  for (const tell of observers) tell()
}

function makeOrderStack(chargeAmount: number, complete = true) {
  const s = stack({
    document: ORDER_DOC,
    reply: (req) => ({
      v: 1,
      ruleset_version: VERSION,
      status: 'valid',
      complete,
      can_finalize: complete,
      domains: [[0, [0, 1]], [1, [2, 3]], [2, [4, 5, 6]], [3, [7, 8]]],
      chosen: [[2, (req.selections ?? []).filter((x: [number, number]) => x[0] === 2).map((x: [number, number]) => x[1])]],
      defaults_applied: [],
      notices: { entries: [], truncated: false },
      nested: [],
      hidden: { features: [], numbers: [] },
      missing: { features: complete ? [] : [1], truncated: false },
      ...(complete ? { price: { currency: 'EUR', lines: [[0, 100_000]], total: 100_000, recurring: [] } } : {}),
    }),
  })
  const orig = s.fetch.getMockImplementation() as typeof fetch
  s.fetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname
    if (path === '/v1/orders/evaluate') {
      const body = JSON.parse(String(init?.body))
      return new Response(JSON.stringify({
        v: 1,
        ruleset_version: VERSION,
        status: 'valid',
        complete: true,
        positions: body.positions.map((p: unknown, index: number) => ({ index, reply: { v: 1, ruleset_version: VERSION, status: 'valid', complete: true, can_finalize: true, domains: [[0, [0]]], chosen: [], defaults_applied: [], notices: { entries: [], truncated: false }, nested: [], hidden: { features: [], numbers: [] }, missing: { features: [], truncated: false }, price: { currency: 'EUR', lines: [[0, 100_000]], total: 100_000, recurring: [] } } })),
        order: { mode: 'per_item', subtotal: 100_000, amounts: [100_000], lines: [[0, chargeAmount]], total: 100_000 + chargeAmount },
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return orig(input, init)
  })
  return s
}

describe('<osnova-configurator> responsive layout (B1)', () => {
  afterEach(() => {
    document.body.replaceChildren()
    globalThis.ResizeObserver = origRO
    observers = []
    delete (window as unknown as { visualViewport?: unknown }).visualViewport
  })

  it('switches cleanly between narrow (320, 360) and wide (768, 1024, 1366) layouts with appropriate steppers', async () => {
    globalThis.ResizeObserver = class {
      constructor(cb: () => void) { observers.push(cb) }
      observe() {}
      disconnect() {}
      unobserve() {}
    } as unknown as typeof ResizeObserver

    const el = await mount(makeOrderStack(0), { locale: 'en' })
    for (const w of [320, 360]) {
      setWidth(el, w)
      expect($(el, '.layout.narrow'), `width ${w}`).not.toBeNull()
      expect($(el, '.stepper-mobile'), `width ${w}`).not.toBeNull()
      expect($(el, '.stepper-row'), `width ${w}`).toBeNull()
      expect(text(el)).toContain('Step 1 of 3')
      expect($(el, '[data-testid="price-bar"]')).not.toBeNull()
    }

    // Open mobile step sheet and navigate to step 2
    click($(el, '[data-focus="stepper-toggle"]')!)
    expect($(el, '#stepper-sheet')).not.toBeNull()
    click($(el, '[data-focus="step-s2"]')!)
    expect($(el, '#stepper-sheet')).toBeNull()
    expect(text(el)).toContain('Step 2 of 3')

    for (const w of [768, 1024, 1366]) {
      setWidth(el, w)
      expect($(el, '.layout.wide'), `width ${w}`).not.toBeNull()
      expect($(el, '.aside'), `width ${w}`).not.toBeNull()
      expect($(el, '.stepper-row'), `width ${w}`).not.toBeNull()
      expect($$(el, '.step-arrow'), `width ${w}`).toHaveLength(2)
      expect($(el, '[data-testid="price-bar"]'), `width ${w}`).toBeNull()
    }
  })

  it('shows "excl. services" / «без послуг» in the phone bar only for positive order charges with no blocking issues', async () => {
    globalThis.ResizeObserver = class {
      constructor(cb: () => void) { observers.push(cb) }
      observe() {}
      disconnect() {}
      unobserve() {}
    } as unknown as typeof ResizeObserver

    const el = await mount(makeOrderStack(2500, true), { locale: 'en' })
    setWidth(el, 360)
    await settle(400)
    expect($(el, '[data-testid="bar-total"]')?.textContent).toContain('excl. services')

    el.setAttribute('locale', 'uk')
    await settle()
    expect($(el, '[data-testid="bar-total"]')?.textContent).toContain('без послуг')

    // Zero charge -> omitted
    document.body.replaceChildren()
    const elZero = await mount(makeOrderStack(0, true), { locale: 'en' })
    setWidth(elZero, 360)
    await settle(400)
    expect($(elZero, '[data-testid="bar-total"]')?.textContent).not.toContain('excl. services')
  })

  it('toggles data-kbd-open and --_vv-top when visualViewport shrinks for phone keyboard', async () => {
    const listeners = new Map<string, Set<() => void>>()
    const vv = {
      height: 800,
      offsetTop: 0,
      addEventListener: vi.fn((type: string, fn: () => void) => {
        if (!listeners.has(type)) listeners.set(type, new Set())
        listeners.get(type)!.add(fn)
      }),
      removeEventListener: vi.fn((type: string, fn: () => void) => {
        listeners.get(type)?.delete(fn)
      }),
    }
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv })

    const el = await mount(makeOrderStack(0), { locale: 'en' })
    const root = el.shadowRoot!.querySelector('.root') as HTMLElement
    expect(root.hasAttribute('data-kbd-open')).toBe(false)

    vv.height = 480
    vv.offsetTop = 24
    listeners.get('resize')?.forEach((fn) => fn())
    expect(root.hasAttribute('data-kbd-open')).toBe(true)
    expect(root.style.getPropertyValue('--_vv-top')).toBe('24px')

    vv.height = 800
    vv.offsetTop = 0
    listeners.get('resize')?.forEach((fn) => fn())
    expect(root.hasAttribute('data-kbd-open')).toBe(false)
    expect(root.style.getPropertyValue('--_vv-top')).toBe('')
  })
})
