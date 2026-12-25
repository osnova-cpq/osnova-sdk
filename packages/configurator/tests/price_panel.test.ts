// @vitest-environment jsdom
// A2: Price breakdown disclosure (closed by default, 0 extra /v1/evaluate requests), recurring prices with localized periods,
// recommended retail price, shown formula values, and "How is this price made?" (price_trace).
import doc from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import { afterEach, describe, expect, it } from 'vitest'
import { $, $$, click, mount, settle, stack, text, VERSION } from './helpers'

const FULL_DOC = {
  ...doc,
  price_tax: 'excluded',
  numbers: [{ idx: 0, code: 'days', name: 'Lead time', unit: 'd', scale: 0, min: 1, max: 30, step: 1, default: 5, required: false, display: 'number', help: null }],
  formulas: [{ idx: 0, code: 'area', name: 'Area', unit: 'm²', scale: 2 }],
  price_lines: [
    { idx: 0, code: 'base', name: 'Base price', kind: 'fixed' },
    { idx: 1, code: 'vol', name: 'Volume tier', kind: 'tier' },
    { idx: 2, code: 'blk', name: 'Support blocks', kind: 'block' },
    { idx: 3, code: 'disc', name: 'Partner discount', kind: 'percent' },
    { idx: 4, code: 'sub', name: 'Subtotal line', kind: 'sum' },
  ],
}

function pricedReply(extra: Record<string, unknown> = {}, includePrice = true) {
  return {
    v: 1,
    ruleset_version: VERSION,
    status: 'valid',
    complete: includePrice,
    can_finalize: includePrice,
    domains: [[0, [0, 1]], [1, [2, 3]], [2, [4, 5, 6]], [3, [7, 8]]],
    chosen: [[2, [4]]],
    defaults_applied: [],
    notices: { entries: [], truncated: false },
    nested: [],
    hidden: { features: [], numbers: [] },
    missing: { features: includePrice ? [] : [1], truncated: false },
    values: [[0, 245]],
    ...(includePrice
      ? {
          price: {
            currency: 'EUR',
            total: 120_000,
            lines: [
              [0, 100_000],
              [1, 30_000],
              [2, 10_000],
              [3, -20_000],
            ],
            recurring: [{ period: 'month', total: 5_000 }],
            detail: [
              { node: 1, kind: 'slab', band: 1, number: 0, quantity: 3, way: 'lead' },
              { node: 2, kind: 'block', included: 2, extra: 4, blocks: 2 },
            ],
            trace: {
              entries: [
                { node: 0, kind: 'fixed', line: true, amount: 100_000, cause: { always: true, region: true } },
                { node: 1, kind: 'tier', line: true, amount: 30_000, mode: 'slab', band: 1, number: 0, quantity: 3, way: 'lead', cause: { option: 0 } },
                { node: 2, kind: 'block', line: true, amount: 10_000, included: 2, extra: 4, blocks: 2, cause: { option: 4 } },
                { node: 4, kind: 'sum', line: false, amount: 140_000, of: [0, 1, 2], cause: { always: true } },
                { node: 3, kind: 'percent', line: true, amount: -20_000, bps: -1429, of: [4], base: 140_000, cause: { always: true } },
              ],
              total: { of: [0, 1, 2, 3], floored: true, truncated: true },
              truncated: true,
            },
            ...extra,
          },
        }
      : {}),
  }
}

describe('<osnova-configurator> price breakdown, recommended price, recurring & trace (A2)', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it('requests price_detail and price_trace in the single evaluate call, keeps breakdown closed by default, and sends 0 extra requests when opened', async () => {
    const s = stack({ document: FULL_DOC, reply: () => pricedReply() })
    const el = await mount(s, { locale: 'en' })

    expect(s.evaluates).toHaveLength(1)
    expect(s.evaluates[0]!.want).toEqual(expect.arrayContaining(['price_detail', 'price_trace']))

    const details = $(el, '[data-testid="price-breakdown"]') as HTMLDetailsElement
    expect(details).not.toBeNull()
    expect(details.open).toBe(false)
    expect(text(el)).not.toContain('Volume band 2 prices every unit.')
    expect(text(el)).toContain('Every month: 50.00')
    expect(text(el)).toContain('without VAT')

    // Open "Price breakdown" -> lazy loads price-details.js, sends 0 extra /v1/evaluate calls
    details.open = true
    details.dispatchEvent(new Event('toggle'))
    await settle(40)
    expect(s.evaluates).toHaveLength(1)
    expect(text(el)).toContain('Base price')
    expect(text(el)).toContain('Volume band 2 prices every unit. Based on 3 days ahead (lead time).')
    expect(text(el)).toContain('2 included, 4 more in 2 billed blocks.')
    expect(text(el)).toContain('Calculated from your answers')
    expect(text(el)).toContain('Area')
    expect(text(el)).toContain('2.45 m²')

    // Open "How is this price made?" -> still 0 extra /v1/evaluate calls
    const toggle = $(el, '[data-focus="trace-toggle"]')!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    click(toggle)
    await settle(20)
    expect(s.evaluates).toHaveLength(1)
    expect($(el, '[data-focus="trace-toggle"]')!.getAttribute('aria-expanded')).toBe('true')
    const panel = $(el, '#price-trace-panel')!
    expect(panel.textContent).toContain('Always · Region: EU')
    expect(panel.textContent).toContain('Size: Small')
    expect(panel.textContent).toContain('Subtotal')
    expect(panel.textContent).toContain('Sum of 3 items = 1,400.00')
    expect(panel.textContent).toContain('of 1,400.00 = ')
    expect(panel.textContent).toContain('Showing the first 256 steps.')
    expect(panel.textContent).toContain('Floored at zero.')
  })

  it('shows "Your price" and "Recommended retail price" when recommended is present, in EN and UK', async () => {
    const s = stack({
      document: FULL_DOC,
      reply: () => pricedReply({ recommended: { total: 150_000, lines: [[0, 150_000]] } }),
    })
    const el = await mount(s, { locale: 'en' })
    expect(text(el)).toContain('Your price')
    expect(text(el)).toContain('Recommended retail price')
    expect($(el, '[data-testid="recommended"]')!.textContent).toContain('€1,500.00')

    el.setAttribute('locale', 'uk')
    await settle(20)
    expect(text(el)).toContain('Ваша ціна')
    expect(text(el)).toContain('Рекомендована роздрібна ціна')
    expect($(el, '[data-testid="recommended"]')!.textContent).toContain('1\u00a0500,00\u00a0€')
    expect(text(el)).toContain('Щомісяця: 50,00')
    expect(text(el)).toContain('без ПДВ')

    const details = $(el, '[data-testid="price-breakdown"]') as HTMLDetailsElement
    details.open = true
    details.dispatchEvent(new Event('toggle'))
    await settle(40)
    expect(text(el)).toContain('Діапазон обсягу 2: така ціна діє для кожної одиниці. Враховано 3 дні наперед (lead time).')
    expect(text(el)).toContain('Включено 2, ще 4 у 2 оплачуваних блоках.')

    click($(el, '[data-focus="trace-toggle"]')!)
    await settle(20)
    const panel = $(el, '#price-trace-panel')!
    expect(panel.textContent).toContain('Сума за 3 позиції = 1\u00a0400,00')
    expect(panel.textContent).toContain('Показано перші 256 кроків.')
    expect(panel.textContent).toContain('Нижня межа — нуль.')
  })

  it('shows calculated formula values directly when unpriced', async () => {
    const s = stack({ document: FULL_DOC, reply: () => pricedReply({}, false) })
    const el = await mount(s, { locale: 'en' })
    expect(text(el)).toContain('Make the remaining choices to see the price.')
    expect(text(el)).toContain('Calculated from your answers')
    expect(text(el)).toContain('Area')
    expect(text(el)).toContain('2.45 m²')
    expect($$(el, '[data-testid="price-breakdown"]')).toHaveLength(0)
  })
})
