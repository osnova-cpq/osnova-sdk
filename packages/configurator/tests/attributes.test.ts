import { afterEach, describe, expect, it } from 'vitest'
import doc from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import { siblingUrl } from '../src/element'
import { $, $$, click, mount, settle, stack, text } from './helpers'

afterEach(() => {
  document.body.replaceChildren()
})

const multi = { ...doc, regions: [{ code: 'EU' }, { code: 'US' }], currencies: [{ code: 'EUR', decimals: 2 }, { code: 'USD', decimals: 2 }] }
const pick = async (el: HTMLElement, code: string) => {
  click($$(el, 'input').find((i) => (i as HTMLInputElement).value === code) as HTMLInputElement)
  await settle()
}

describe('attributes and properties', () => {
  it('sends the currency and region attributes as the evaluation context, and falls back to the first of the catalog for an unknown one', async () => {
    const s = stack({ document: multi })
    await mount(s, { currency: 'USD', region: 'US' })
    expect(s.evaluates[0]!.context).toEqual({ region: 'US', currency: 'USD' })
    document.body.replaceChildren()
    const s2 = stack({ document: multi })
    await mount(s2, { currency: 'JPY', region: 'XX' })
    expect(s2.evaluates[0]!.context).toEqual({ region: 'EU', currency: 'EUR' })
  })

  it('draws a currency selector only when the catalog has several, and re-prices in the chosen one keeping the answers', async () => {
    const s = stack({ document: multi })
    const el = await mount(s)
    await pick(el, 'small')
    const select = $$(el, 'select').find((x) => x.getAttribute('data-focus') === 'ctx-cur') as HTMLSelectElement
    expect(select).toBeTruthy()
    select.value = 'USD'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    const last = s.evaluates.at(-1)!
    expect(last.context.currency).toBe('USD')
    expect(last.selections).toEqual([[0, 0]])
  })

  it('changes language by the locale attribute without a request, and reads the page language when there is no attribute', async () => {
    const s = stack()
    const el = await mount(s)
    const before = s.fetch.mock.calls.length
    el.setAttribute('locale', 'uk')
    await settle()
    expect(text(el)).toContain('Ціна')
    expect(s.fetch.mock.calls.length).toBe(before)
    document.body.replaceChildren()
    document.documentElement.lang = 'uk'
    const el2 = await mount(stack(), { locale: '' })
    expect(text(el2)).toContain('Ціна')
    document.documentElement.lang = ''
  })

  it('starts again when the catalog attribute changes, with the new catalog and no old answers', async () => {
    const s = stack()
    const el = await mount(s)
    await pick(el, 'small')
    el.setAttribute('catalog', 'c0000000-0000-4000-8000-000000000002')
    await settle(40)
    expect(s.evaluates.at(-1)!.selections).toEqual([])
  })

  it('derives the quote and asset addresses from an api. address, and not from anything else', () => {
    expect(siblingUrl('https://api.example.com', 'quotes')).toBe('https://quotes.example.com')
    expect(siblingUrl('https://api.staging.example.com/', 'assets')).toBe('https://assets.staging.example.com')
    expect(siblingUrl('http://127.0.0.1:8787', 'quotes')).toBeNull()
    expect(siblingUrl('not a url', 'quotes')).toBeNull()
  })

  it('takes the pictures of the hosted service from their own domain, and only those', () => {
    expect(siblingUrl('https://api.osnovacpq.com', 'assets')).toBe('https://assets.osnovacpqusercontent.com')
    expect(siblingUrl('https://api.osnovacpq.com/', 'assets')).toBe('https://assets.osnovacpqusercontent.com')
    expect(siblingUrl('https://api.osnovacpq.com', 'quotes')).toBe('https://quotes.osnovacpq.com')
    expect(siblingUrl('https://api.staging.osnovacpq.com', 'assets')).toBe('https://assets.staging.osnovacpq.com')
    expect(siblingUrl('https://api.osnovacpq.com.example.com', 'assets')).toBe('https://assets.osnovacpq.com.example.com')
  })

  it('exposes the confirmed configuration and its link as properties', async () => {
    const s = stack()
    const el = await mount(s)
    expect(el.configuration).not.toBeNull()
    await pick(el, 'large')
    expect(el.currentLink).toContain('s=0.1')
  })
})

describe('events', () => {
  it('bubble through the shadow boundary: a listener on document hears them', async () => {
    const s = stack()
    const heard: string[] = []
    const listener = (e: Event) => heard.push(e.type)
    document.addEventListener('osnova-change', listener)
    const el = await mount(s)
    await pick(el, 'small')
    document.removeEventListener('osnova-change', listener)
    expect(heard.length).toBeGreaterThan(1)
  })

  it('osnova-change carries the configuration, whether it is complete and a link that reopens it', async () => {
    const s = stack()
    const details: any[] = []
    const el = await mount(s, {}, (e) => e.addEventListener('osnova-change', (ev: any) => details.push(ev.detail)))
    for (const code of ['small', 'steel', 'cover']) await pick(el, code)
    const last = details.at(-1)
    expect(last.complete).toBe(true)
    expect(last.configuration.price.total.amountMinor).toBe(123450n)
    // the link, given back as the initial state of a new element, sends the same choices in its first request
    document.body.replaceChildren()
    const s2 = stack()
    await mount(s2, { link: last.link })
    expect(s2.evaluates[0]!.selections).toEqual(expect.arrayContaining([[0, 0], [1, 2], [2, 4]]))
  })

  it('osnova-complete fires again only after the configuration became incomplete and complete again', async () => {
    const s = stack()
    let n = 0
    const el = await mount(s, {}, (e) => e.addEventListener('osnova-complete', () => n++))
    for (const code of ['small', 'steel', 'cover']) await pick(el, code)
    expect(n).toBe(1)
    await pick(el, 'strap') // still complete: no second event
    expect(n).toBe(1)
    await pick(el, 'strap') // both off again: incomplete (the fixture engine wants one extra)
    await pick(el, 'cover')
    expect(n).toBe(1)
    await pick(el, 'cover') // complete again: the event fires again
    expect(n).toBe(2)
  })

  it('osnova-error carries a public code, a buyer sentence, retryable and where it happened', async () => {
    const s = stack({ evaluateResponse: () => new Response(JSON.stringify({ error: 'KEY_INVALID', message: 'raw' }), { status: 401, headers: { 'content-type': 'application/json' } }) })
    const seen: any[] = []
    const el = await mount(s, {}, (e) => e.addEventListener('osnova-error', (ev: any) => seen.push(ev.detail)))
    await settle(40)
    expect(seen[0]).toMatchObject({ code: 'KEY_INVALID', retryable: false, status: 401, during: 'evaluate' })
    expect(seen[0].message).toBe('The store API key is not valid. Tell the store owner.')
    expect(text(el)).toContain('The store API key is not valid.')
  })
})
