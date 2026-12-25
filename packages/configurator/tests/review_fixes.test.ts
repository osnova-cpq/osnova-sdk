// @vitest-environment jsdom
// Found in the review of WIDGET-COMPLETE: a redraw must not send what the buyer types, a missing lazy file must not be asked for in a
// loop, and a link, a transport and a `fetch` given by the page must take effect.
import { afterEach, describe, expect, it } from 'vitest'
import doc from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import { define } from '../src/index'
import { $, $$, click, mount, settle, stack, text, type } from './helpers'

const COMPLETE = 's=0.1,1.2,2.4'
const WITH_CHARGES = { ...doc, order_prices: [{ idx: 0, code: 'delivery', name: 'Delivery' }] }
const WITH_TEXT = { ...doc, texts: [{ idx: 0, code: 'note', name: 'Note', required: false, max_length: 200, constraint: { kind: 'plain' }, form: 'short' }] }
const paths = (s: ReturnType<typeof stack>, from = 0) => s.calls.slice(from).map((c) => new URL(c.url).pathname)

afterEach(() => document.body.replaceChildren())

describe('typing', () => {
  it('sends one request after the pause, and every redraw leaves the focused field where it is', async () => {
    const s = stack({ document: WITH_TEXT })
    const el = await mount(s)
    const field = () => $(el, '[data-focus="t-0"]') as HTMLInputElement
    const before = s.evaluates.length
    const same = field()
    same.focus()
    for (const v of ['h', 'he', 'hel', 'hell', 'hello']) type(field(), v)
    await settle(40)
    expect(s.evaluates.length).toBe(before)
    await settle(400)
    expect(s.evaluates.length).toBe(before + 1)
    expect(field()).toBe(same)
    expect(el.shadowRoot!.activeElement).toBe(same)
    // leaving a field whose answer was already sent sends nothing more
    field().dispatchEvent(new FocusEvent('blur'))
    await settle(40)
    expect(s.evaluates.length).toBe(before + 1)
  })
})

describe('a lazy file that cannot be loaded', () => {
  it('is asked for once, and again only when the buyer asks', async () => {
    let loads = 0
    const el = await mount(stack(), { link: COMPLETE }, (e) => {
      e.quoteLoader = async () => { if (++loads > 20) return new Promise(() => {}); throw new Error('offline') }
    })
    el.goToStep('review')
    await settle(60)
    expect(loads).toBe(1)
    click($(el, '[data-focus="quote-open"]')!)
    await settle(60)
    expect(loads).toBe(2)
  })
})

describe('what the page gives', () => {
  it('a link to another version starts the element again, by the attribute and by applyLink', async () => {
    const s = stack()
    const el = await mount(s)
    for (const [i, go] of [(l: string) => el.setAttribute('link', l), (l: string) => el.applyLink(l)].entries()) {
      const version = String(i + 1).repeat(32)
      const from = s.calls.length
      go(`v=${version}&s=0.1`)
      await settle(60)
      expect(paths(s, from)).toContain(`/v1/catalog/${version}`)
    }
  })

  it('a fetch set before the element is defined is used', () => {
    const el = document.createElement('osnova-late-fetch') as HTMLElement & { fetch?: unknown }
    const mine = stack().fetch
    el.fetch = mine
    document.body.append(el)
    define('osnova-late-fetch')
    expect(el.fetch).toBe(mine)
  })

  it('refresh() moves the order charges to the new transport too', async () => {
    const a = stack({ document: WITH_CHARGES })
    const b = stack({ document: WITH_CHARGES })
    const el = await mount(a, { link: COMPLETE })
    await settle(320)
    expect(a.orders).toHaveLength(1)
    el.fetch = b.fetch
    el.refresh()
    await settle(400)
    expect(a.orders).toHaveLength(1)
    expect(b.orders).toHaveLength(1)
  })

  it('refresh() while a lazy file loads does not lose it', async () => {
    const s = stack({ document: WITH_CHARGES })
    let release = () => {}
    const el = await mount(s, { link: COMPLETE }, (e) => {
      e.priceDetailsLoader = () => new Promise((r) => { const before = release; release = () => { before(); void import('../src/price-details-entry').then(r) } })
    })
    el.refresh()
    await settle(20)
    release()
    await settle(400)
    expect(s.orders).toHaveLength(1)
    expect(text(el)).toContain('Delivery')
  })
})

describe('the basket', () => {
  const withBasket = (e: any) => { e.basket = true; e.basketLoader = () => import('../src/basket-entry') }

  it('keeps the focus in the open dialog when a quantity changes', async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', '') }
    const el = await mount(stack(), { link: COMPLETE }, withBasket)
    await settle(40)
    click($(el, '[data-focus="basket-main-action"]')!)
    await settle(40)
    click($(el, '[data-focus="basket-open-drawer"]')!)
    const more = () => $$(el, 'dialog .qty-btn').at(-1)!
    more().focus()
    click(more())
    await settle(40)
    expect(el.shadowRoot!.activeElement).toBe(more())
    expect(($(el, 'dialog [data-focus="basket-qty-0"]') as HTMLInputElement).value).toBe('2')
  })

  it('does not say "Calculating…" after the evaluation failed', async () => {
    let fail = false
    const s = stack({ evaluateResponse: () => (fail ? new Response('{"error":"RATE_LIMITED","message":"x"}', { status: 400, headers: { 'content-type': 'application/json' } }) : null) })
    const el = await mount(s, { link: COMPLETE }, withBasket)
    await settle(40)
    fail = true
    click($(el, 'input[value="small"]')!)
    await settle(60)
    const main = $(el, '[data-focus="basket-main-action"]') as HTMLButtonElement
    expect(main.disabled).toBe(true)
    expect(main.textContent).toBe('Add to basket')
  })
})
