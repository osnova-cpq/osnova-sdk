// @vitest-environment jsdom
// Rule 176: for a complete configuration of a catalog with order_prices, the element shows what a quote adds (non-zero lines)
// and the engine's total under the price from one debounced /v1/orders/evaluate call. Zero lines are left out; no sums on failure.
import doc from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import { afterEach, describe, expect, it } from 'vitest'
import { $, $$, click, mount, settle, stack, text, VERSION, type Body } from './helpers'

const ORDER_DOC = {
  ...doc,
  price_tax: 'included',
  quantity_mode: 'per_item',
  order_prices: [
    { idx: 0, code: 'install', name: 'Installation' },
    { idx: 1, code: 'delivery', name: 'Delivery' },
    { idx: 2, code: 'lift', name: 'Crane' },
  ],
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function withOrder(orderHandler?: (body: Body) => Response | Promise<Response>, opts?: { recommended?: boolean }) {
  const s = stack({
    document: ORDER_DOC,
    reply: (req) => {
      const picked = new Set<number>((req.selections ?? []).map((x: [number, number]) => x[1]))
      const missing = [0, 1, 2].filter((f) => !(req.selections ?? []).some((x: [number, number]) => x[0] === f))
      const complete = missing.length === 0
      return {
        v: 1,
        ruleset_version: VERSION,
        status: 'valid',
        complete,
        can_finalize: complete,
        domains: [[0, [0, 1]], [1, picked.has(0) ? [2] : [2, 3]], [2, [4, 5, 6]], [3, [7, 8]]],
        chosen: [[2, (req.selections ?? []).filter((x: [number, number]) => x[0] === 2).map((x: [number, number]) => x[1])]],
        defaults_applied: [],
        notices: { entries: [], truncated: false },
        nested: [],
        hidden: { features: [], numbers: [] },
        missing: { features: missing, truncated: false },
        ...(complete
          ? {
              price: {
                currency: 'EUR',
                lines: [[0, 201_000]],
                total: 201_000,
                recurring: [],
                ...(opts?.recommended ? { recommended: { total: 250_000, lines: [[0, 250_000]] } } : {}),
              },
            }
          : {}),
      }
    },
  })
  const baseImpl = s.fetch.getMockImplementation() as typeof fetch
  s.fetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname
    if (path === '/v1/orders/evaluate') {
      const body = JSON.parse(String(init?.body)) as Body
      s.orders.push(body)
      if (orderHandler) return orderHandler(body)
      const q = body.positions[0].quantity
      return json({
        v: 1,
        ruleset_version: VERSION,
        status: 'valid',
        complete: true,
        positions: [{ index: 0, reply: { status: 'valid' } }],
        order: {
          mode: 'per_item',
          subtotal: 201_000 * q,
          amounts: [201_000 * q],
          lines: [
            [0, 10_000 * q],
            [1, 2_500],
            [2, 0],
          ],
          total: 211_000 * q + 2_500,
        },
      })
    }
    return baseImpl(input, init)
  })
  return s
}

async function completeConfig(el: HTMLElement) {
  for (const code of ['small', 'steel', 'cover']) {
    click($$(el, 'input').find((i) => (i as HTMLInputElement).value === code) as HTMLInputElement)
    await settle(15)
  }
}

describe('<osnova-configurator> order charges (A1, rule 176)', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it('shows non-zero order lines and engine total from one debounced /v1/orders/evaluate call', async () => {
    const s = withOrder()
    const el = await mount(s, { locale: 'en' })
    await completeConfig(el)
    await settle(350)

    expect(s.orders).toHaveLength(1)
    expect(s.orders[0]!.positions.map((p: Body) => p.quantity)).toEqual([1])
    const note = $(el, '[data-testid="order-charges"]')
    expect(note).not.toBeNull()
    expect(note!.textContent).toContain('Installation')
    expect(note!.textContent).toContain('100.00')
    expect(note!.textContent).toContain('Delivery')
    expect(note!.textContent).toContain('25.00')
    expect(note!.textContent).not.toContain('Crane')
    expect(note!.textContent).toContain('Total in the quote')
    expect($(el, '[data-testid="quote-total"]')!.textContent).toBe('€2,135.00')
    expect(note!.textContent).toContain('with VAT')
  })

  it('uses exact Ukrainian wording for locale="uk"', async () => {
    const s = withOrder()
    const el = await mount(s, { locale: 'uk' })
    await completeConfig(el)
    await settle(350)

    const note = $(el, '[data-testid="order-charges"]')
    expect(note).not.toBeNull()
    expect(note!.textContent).toContain('Разом у пропозиції')
    expect($(el, '[data-testid="quote-total"]')!.textContent).toContain('2\u00a0135,00\u00a0€')
    expect(note!.textContent).toContain('з ПДВ')
  })

  it('omits the note when all order lines are zero', async () => {
    const s = withOrder(() =>
      json({
        v: 1,
        ruleset_version: VERSION,
        status: 'valid',
        complete: true,
        positions: [{ index: 0, reply: { status: 'valid' } }],
        order: { mode: 'per_item', subtotal: 201_000, amounts: [201_000], lines: [[0, 0], [1, 0], [2, 0]], total: 201_000 },
      }),
    )
    const el = await mount(s, { locale: 'en' })
    await completeConfig(el)
    await settle(350)

    expect(s.orders).toHaveLength(1)
    expect($(el, '[data-testid="order-charges"]')).toBeNull()
  })

  it('names the lines without a sum when /v1/orders/evaluate fails or returns an order error', async () => {
    const s = withOrder(() => json({ error: 'ORDER_PRICING_FAILED' }, 400))
    const el = await mount(s, { locale: 'en' })
    await completeConfig(el)
    await settle(350)

    const note = $(el, '[data-testid="order-charges"]')
    expect(note).not.toBeNull()
    expect(note!.textContent).toBe('The quote may also include: Installation, Delivery, Crane.')
    expect($(el, '[data-testid="quote-total"]')).toBeNull()

    el.setAttribute('locale', 'uk')
    await settle(20)
    expect($(el, '[data-testid="order-charges"]')!.textContent).toBe('У пропозиції також можуть бути: Installation, Delivery, Crane.')
  })

  it('sends no /v1/orders/evaluate while incomplete, without order_prices, or for dealer prices', async () => {
    const incomplete = withOrder()
    const el1 = await mount(incomplete, { locale: 'en' })
    click($$(el1, 'input').find((i) => (i as HTMLInputElement).value === 'small') as HTMLInputElement)
    await settle(350)
    expect(incomplete.orders).toHaveLength(0)
    el1.remove()

    const plain = stack()
    const el2 = await mount(plain, { locale: 'en' })
    await completeConfig(el2)
    await settle(350)
    expect(plain.orders).toHaveLength(0)
    el2.remove()

    const dealer = withOrder(undefined, { recommended: true })
    const el3 = await mount(dealer, { locale: 'en' })
    await completeConfig(el3)
    await settle(350)
    expect(dealer.orders).toHaveLength(0)
    expect($(el3, '[data-testid="order-charges"]')).toBeNull()
  })

  it('keeps stale figures dimmed (aria-busy) while updating and debounces rapid changes', async () => {
    let resolveSecond!: (r: Response) => void
    let call = 0
    const s = withOrder((body): Response | Promise<Response> => {
      call++
      if (call === 1) {
        return json({
          v: 1,
          ruleset_version: VERSION,
          status: 'valid',
          complete: true,
          positions: [{ index: 0, reply: { status: 'valid' } }],
          order: { mode: 'per_item', subtotal: 201_000, amounts: [201_000], lines: [[0, 10_000]], total: 211_000 },
        })
      }
      return new Promise<Response>((resolve) => {
        resolveSecond = resolve
        void body
      })
    })
    const el = await mount(s, { locale: 'en' })
    await completeConfig(el)
    await settle(350)
    expect($(el, '[data-testid="quote-total"]')!.textContent).toBe('€2,110.00')

    // Change option -> stale figures should show aria-busy="true"
    click($$(el, 'input').find((i) => (i as HTMLInputElement).value === 'strap') as HTMLInputElement)
    await settle(30)
    expect($(el, '[data-testid="order-charges"]')?.getAttribute('aria-busy')).toBe('true')
    // Wait for debounce to fire second request
    await settle(300)
    expect(s.orders).toHaveLength(2)
    expect($(el, '[data-testid="order-charges"]')?.getAttribute('aria-busy')).toBe('true')

    resolveSecond(
      json({
        v: 1,
        ruleset_version: VERSION,
        status: 'valid',
        complete: true,
        positions: [{ index: 0, reply: { status: 'valid' } }],
        order: { mode: 'per_item', subtotal: 201_000, amounts: [201_000], lines: [[0, 15_000]], total: 216_000 },
      }),
    )
    await settle(30)
    expect($(el, '[data-testid="order-charges"]')?.getAttribute('aria-busy')).toBeNull()
    expect($(el, '[data-testid="quote-total"]')!.textContent).toBe('€2,160.00')
    expect(text(el)).toContain('150.00')
  })
})
