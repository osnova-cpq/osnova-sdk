// The element while something else happens: a newer version, a slow reply, a request on its way, another language.
import { afterEach, describe, expect, it } from 'vitest'
import doc from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import { $, $$, CATALOG, click, defaultReply, mount, settle, stack, type, VERSION } from './helpers'

afterEach(() => document.body.replaceChildren())

const loader = () => import('../src/basket')
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
const button = (el: HTMLElement, label: string) => $$(el, 'button').find((b) => b.textContent === label) as HTMLElement
const pick = async (el: HTMLElement, code: string) => {
  click($$(el, 'input').find((i) => (i as HTMLInputElement).value === code) as HTMLElement)
  await settle()
}
const toReview = (el: HTMLElement) => click(($(el, 'button[data-focus="next"]') ?? $$(el, 'button.step').at(-1)) as HTMLElement)
const qty = (el: HTMLElement, i: number) => $(el, `[data-focus="basket-qty-${i}"]`) as HTMLInputElement
const send = async (el: HTMLElement) => {
  $(el, 'form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await settle(40)
}
async function buyer(el: HTMLElement) {
  click(button(el, 'Request a quote'))
  await settle()
  type($(el, '[data-focus="buyer-name"]') as HTMLInputElement, 'Olena')
  type($(el, '[data-focus="buyer-email"]') as HTMLInputElement, 'o@example.com')
}
async function ready(s: ReturnType<typeof stack>, attrs: Record<string, string> = {}) {
  const el = await mount(s, attrs, (e) => { e.basketLoader = loader })
  for (const code of ['small', 'steel', 'cover']) await pick(el, code)
  toReview(el)
  await settle(60)
  return el
}
const add = async (el: HTMLElement) => {
  click(button(el, 'Add to basket'))
  await settle()
}
/** Holds the next answers of one path until the returned function is called. */
function hold(s: ReturnType<typeof stack>, path: string) {
  const answer = s.fetch.getMockImplementation() as any
  let open = () => {}
  const gate = new Promise<void>((r) => { open = r })
  s.fetch.mockImplementation(async (u: any, i: any) => {
    if (String(u).includes(path)) await gate
    return answer(u, i)
  })
  return open
}

/** The next version of the example: the same codes, the two sizes in the other order. */
const V2 = 'b'.repeat(32)
const next = structuredClone(doc) as any
const swap = (o: number) => (o === 0 ? 1 : o === 1 ? 0 : o)
for (const o of next.options) o.idx = swap(o.idx)
next.options.sort((a: any, b: any) => a.idx - b.idx)
for (const f of next.features) f.options = f.options.map(swap).sort((a: number, b: number) => a - b)

/** The first version is withdrawn: evaluate refuses it and the catalog points at the second. */
function withdraw(s: ReturnType<typeof stack>, document: any = next) {
  const answer = s.fetch.getMockImplementation() as any
  s.fetch.mockImplementation(async (u: any, i: any) => {
    const url = String(u)
    if (url.includes('/v1/catalog/current/')) return json({ catalog_id: CATALOG, version: V2 })
    if (url.endsWith(`/v1/catalog/${V2}`)) return json(document)
    if (url.endsWith('/v1/evaluate')) {
      const body = JSON.parse(String(i?.body))
      if (body.ruleset_version === VERSION) return json({ error: 'UNKNOWN_RULESET', message: 'x' }, 404)
      const reply = defaultReply({ ...body, selections: body.selections.map((p: number[]) => [p[0], swap(p[1] as number)]) })
      return json({ ...reply, ruleset_version: V2, why: undefined, domains: reply.domains.map((d: any) => [d[0], d[1].map(swap).sort()]) })
    }
    return answer(u, i)
  })
}

describe('a newer version while the buyer is choosing', () => {
  it('the quote request names the new version and the same choices in its indexes', async () => {
    const s = stack()
    const el = await mount(s)
    for (const code of ['small', 'steel']) await pick(el, code)
    withdraw(s)
    await pick(el, 'cover')
    toReview(el)
    await buyer(el)
    await send(el)
    const r = s.quoteRequests[0]?.body as any
    expect(r.ruleset_version).toBe(V2)
    expect(r.request.selections).toEqual([[0, 1], [1, 2], [2, 4]])
    expect(el.currentLink).toContain(`v=${V2}`)
    expect(el.currentLink).toContain('s=0.1%2C')
  })

  it('a set keeps working when the new version has no such option any more', async () => {
    const s = stack()
    const el = await mount(s)
    await pick(el, 'cover')
    const without = structuredClone(next)
    without.options.find((o: any) => o.code === 'cover').code = 'lid'
    withdraw(s, without)
    await pick(el, 'small')
    const other = without.options.find((o: any) => o.feature_idx === 2 && o.code !== 'lid')
    await pick(el, other.code)
    expect(el.configuration.features.extras.selected).toEqual([other.code])
  })

  it('the basket moves with it', async () => {
    const s = stack()
    const el = await ready(s, { basket: '1' })
    await add(el)
    withdraw(s)
    click($(el, '[data-position-edit="0"]') as HTMLElement)
    await settle(40)
    toReview(el)
    click(button(el, 'Save changes'))
    await settle()
    expect(s.orders.at(-1)).toMatchObject({ ruleset_version: V2, positions: [{ selections: [[0, 1], [1, 2], [2, 4]] }] })
  })
})

describe('the basket', () => {
  it('keeps a position added while the request was on its way', async () => {
    const s = stack()
    const el = await ready(s, { basket: '1' })
    type($(el, '[data-focus="basket-label"]') as HTMLInputElement, 'First')
    await add(el)
    await buyer(el)
    const open = hold(s, '/v1/quote-requests')
    await send(el)
    type($(el, '[data-focus="basket-label"]') as HTMLInputElement, 'Second')
    await add(el)
    open()
    await settle(40)
    expect(s.quoteRequests[0]?.body.positions).toHaveLength(1)
    expect($$(el, '[data-position] strong').map((n) => n.textContent)).toEqual(['Second'])
  })

  it('never shows one position the amount of another, nor an old total in its event', async () => {
    const s = stack()
    const el = await ready(s, { basket: '1' })
    for (const q of ['1', '3']) {
      type($(el, '[data-focus="basket-quantity"]') as HTMLInputElement, q)
      await add(el)
    }
    const amount = (i: number) => $$(el, '[data-position]')[i]?.querySelector('[part=price]')?.textContent
    const shown = amount(1)
    const events: any[] = []
    el.addEventListener('osnova-basket-change', (e: any) => events.push(e.detail))
    const open = hold(s, '/v1/orders/evaluate')
    click($(el, '[data-position-remove="0"]') as HTMLElement)
    await settle()
    expect(amount(0)).toBe(shown)
    expect(events).toEqual([{ size: 1, positions: [{ label: '', quantity: 3 }], total: null }])
    open()
    await settle()
    expect(events.at(-1).total).not.toBeNull()
  })

  it('a quantity being typed survives a reply and is saved when the field is left', async () => {
    const s = stack()
    const el = await ready(s, { basket: '1' })
    await add(el)
    await add(el)
    const open = hold(s, '/v1/orders/evaluate')
    qty(el, 0).value = '5'
    qty(el, 0).dispatchEvent(new Event('change', { bubbles: true }))
    qty(el, 1).focus()
    type(qty(el, 1), '7')
    open()
    await settle()
    expect(qty(el, 1).value).toBe('7')
    qty(el, 1).blur()
    await settle()
    expect(s.orders.at(-1)?.positions.map((p: any) => p.quantity)).toEqual([5, 7])
  })

  it('takes nothing while the answer to the last change is awaited', async () => {
    const s = stack()
    const el = await ready(s, { basket: '1' })
    click($(el, '[data-focus="back"]') as HTMLElement)
    await settle()
    const open = hold(s, '/v1/evaluate')
    await pick(el, 'large')
    toReview(el)
    expect((button(el, 'Add to basket') as HTMLButtonElement).disabled).toBe(true)
    open()
    await settle()
    await add(el)
    expect(s.orders.at(-1)?.positions[0].selections).toEqual([[0, 1], [1, 2], [2, 4]])
  })
})

describe('sentences follow the language', () => {
  it('a refused quote request', async () => {
    const el = await ready(stack({ quote: () => json({ error: 'KEY_EXPIRED', message: 'x' }, 401) }))
    await buyer(el)
    await send(el)
    expect($(el, 'form .error')?.textContent).toMatch(/[a-z]/)
    el.locale = 'uk'
    expect($(el, 'form .error')?.textContent).toMatch(/[а-яі]/)
  })

  it('a failed evaluation above the questions, and a failed start', async () => {
    let fail = false
    const s = stack({ evaluateResponse: () => (fail ? json({ error: 'INVALID_REQUEST', message: 'x' }, 400) : null) })
    const el = await mount(s)
    fail = true
    await pick(el, 'small')
    expect($(el, '[role=alert]')?.textContent).toMatch(/[a-z]/)
    el.locale = 'uk'
    expect($(el, '[role=alert]')?.textContent).toMatch(/[а-яі]/)
    const off = await mount(stack(), { catalog: '' })
    off.locale = 'uk'
    expect($(off, '[role=alert]')?.textContent).toMatch(/[а-яі]/)
  })
})

it('a link whose version cannot be read for a moment is not opened without its choices', async () => {
  const s = stack()
  const answer = s.fetch.getMockImplementation() as any
  s.fetch.mockImplementation(async (u: any, i: any) => (String(u).includes(`/v1/catalog/${V2}`) ? json({ error: 'INTERNAL' }, 501) : answer(u, i)))
  const errors: any[] = []
  const el = await mount(s, { link: `v=${V2}&s=0.0` }, (e) => e.addEventListener('osnova-error', (x: any) => errors.push(x.detail)))
  expect(errors).toHaveLength(1)
  expect(s.evaluates).toHaveLength(0)
  expect($(el, '[role=alert]')).not.toBeNull()
})

describe('before the first reply', () => {
  it('draws no question, so none is pushed away by those the reply adds', async () => {
    const s = stack()
    const open = hold(s, '/v1/evaluate')
    const mounting = mount(s)
    await new Promise((r) => setTimeout(r, 60))
    const el = document.querySelector('osnova-configurator') as HTMLElement
    expect($(el, '.waiting')).not.toBeNull()
    expect($$(el, '[data-q]')).toHaveLength(0)
    open()
    await mounting
    await settle()
    expect($(el, '.waiting')).toBeNull()
    expect($$(el, '[data-q]').length).toBeGreaterThan(0)
  })
})
