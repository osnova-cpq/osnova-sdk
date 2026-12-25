import { afterEach, describe, expect, it } from 'vitest'
import { $, $$, click, defaultReply, mount, QUOTES, settle, stack, text, type, KEY } from './helpers'

afterEach(() => {
  document.body.replaceChildren()
})

const pick = async (el: HTMLElement, code: string) => {
  click($$(el, 'input').find((i) => (i as HTMLInputElement).value === code) as HTMLInputElement)
  await settle()
}
/** A complete configuration, the review step open, the form open. */
async function ready(s: ReturnType<typeof stack>, attrs: Record<string, string> = {}, setup?: (el: any) => void) {
  const el = await mount(s, attrs, setup)
  for (const code of ['small', 'steel', 'cover']) await pick(el, code)
  return el
}
// a catalog without layout has one step, so the review is reached by its "Review" button; with steps, by the stepper's last button
const toReview = (el: HTMLElement) => click(($(el, 'button[data-focus="next"]') ?? $$(el, 'button.step').at(-1)) as HTMLElement)
const button = (el: HTMLElement, label: string) => $$(el, 'button').find((b) => b.textContent === label) as HTMLElement
const fill = (el: HTMLElement, key: string, value: string) => type($(el, `[data-focus="buyer-${key}"]`) as HTMLInputElement, value)
const send = async (el: HTMLElement) => {
  ;($(el, 'form') as HTMLFormElement).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await settle(40)
}

describe('request a quote', () => {
  it('is drawn on the review step only for a complete configuration, and not at all without a quote address', async () => {
    const s = stack()
    const el = await mount(s)
    toReview(el)
    await settle()
    // nothing is complete yet
    expect(button(el, 'Request a quote')).toBeUndefined()
    document.body.replaceChildren()
    const s2 = stack()
    const el2 = await ready(s2, { quotes: '', api: 'http://127.0.0.1:8787' })
    toReview(el2)
    await settle()
    expect(button(el2, 'Request a quote')).toBeUndefined()
  })

  it('asks for a name and a way to be reached, and sends nothing until both are there', async () => {
    const s = stack()
    const el = await ready(s)
    toReview(el)
    await settle()
    click(button(el, 'Request a quote'))
    await settle()
    await send(el)
    expect(s.quoteRequests).toHaveLength(0)
    expect(text(el)).toContain('Enter your name.')
    expect(text(el)).toContain('Enter a phone number or an email.')
    fill(el, 'name', 'Olena')
    await send(el)
    expect(s.quoteRequests).toHaveLength(0)
    fill(el, 'email', 'olena@example.com')
    fill(el, 'quantity', '0')
    await send(el)
    expect(s.quoteRequests).toHaveLength(0)
    expect(text(el)).toContain('Enter a whole number from 1 to 1,000,000,000.')
  })

  it('sends the settled choices, the quantity and the buyer with the publishable key, then shows the request id and fires the event', async () => {
    // the engine applies a default (gift: off) that the buyer never touched: the request must carry it
    const s = stack({ reply: (req) => ({ ...defaultReply(req), defaults_applied: [[3, 7]] }) })
    const sent: any[] = []
    const el = await ready(s, { locale: 'en' }, (e) => e.addEventListener('osnova-quote-requested', (ev: any) => sent.push(ev.detail)))
    toReview(el)
    await settle()
    click(button(el, 'Request a quote'))
    await settle()
    fill(el, 'name', '  Olena  ')
    fill(el, 'phone', '+380 50 000 00 00')
    fill(el, 'quantity', '3')
    fill(el, 'comment', 'Delivery in March')
    await send(el)
    expect(s.quoteRequests).toHaveLength(1)
    const { body, headers } = s.quoteRequests[0]!
    expect(headers.get('authorization')).toBe(`Bearer ${KEY}`)
    expect(headers.get('accept-language')).toBe('en')
    expect(body.catalog_id).toBe('c0000000-0000-4000-8000-000000000001')
    expect(body.ruleset_version).toBe('a'.repeat(32))
    expect(body.request.context).toEqual({ region: 'EU', currency: 'EUR' })
    expect(body.request.selections).toEqual([[0, 0], [1, 2], [2, 4], [3, 7]])
    expect(body.request.quantity).toBe(3)
    expect(body.buyer).toEqual({ name: 'Olena', phone: '+380 50 000 00 00' })
    expect(body.comment).toBe('Delivery in March')
    expect(JSON.stringify(body)).not.toContain('osn_pk_')
    expect(sent).toEqual([{ id: 'qr-1' }])
    expect(text(el)).toContain('Your request was sent')
    expect(text(el)).toContain('qr-1')
  })

  it('sends to the quote address the page gave, or the one derived from an api. address', async () => {
    const s = stack()
    const el = await ready(s, { quotes: '' , api: 'https://api.example.test' })
    toReview(el)
    await settle()
    click(button(el, 'Request a quote'))
    await settle()
    fill(el, 'name', 'A')
    fill(el, 'email', 'a@example.com')
    await send(el)
    expect(s.calls.some((c) => c.url === 'https://quotes.example.test/v1/quote-requests')).toBe(true)
    expect(QUOTES).toBe('https://quotes.example.test')
  })

  it('keeps what the buyer typed and shows the Ukrainian sentence and next step when the quote Worker refuses', async () => {
    const s = stack({ quote: () => new Response(JSON.stringify({ error: 'QUOTE_REQUEST_DAILY_LIMIT_REACHED', message: 'raw server text' }), { status: 429, headers: { 'content-type': 'application/json', 'x-request-id': 'req-quote' } }) })
    const errs: any[] = []
    const el = await ready(s, { locale: 'uk' }, (e) => e.addEventListener('osnova-error', (ev: any) => errs.push(ev.detail)))
    toReview(el)
    await settle()
    click(button(el, 'Запросити комерційну пропозицію'))
    await settle()
    fill(el, 'name', 'Олена')
    fill(el, 'email', 'o@example.com')
    await send(el)
    expect(s.quoteRequests[0]!.headers.get('accept-language')).toBe('uk')
    expect(text(el)).toContain('Магазин досяг денного ліміту запитів на комерційну пропозицію. Зверніться до продавця напряму.')
    expect(text(el)).not.toContain('raw server text')
    expect(($(el, '[data-focus="buyer-name"]') as HTMLInputElement).value).toBe('Олена')
    expect(errs.at(-1)).toMatchObject({ code: 'QUOTE_REQUEST_DAILY_LIMIT_REACHED', during: 'quote', status: 429, retryable: true, requestId: 'req-quote' })
  })

  it('keeps the retry key while the request is unchanged, and takes a new one after an edit', async () => {
    let fail = true
    const s = stack({
      quote: () =>
        fail
          ? new Response(JSON.stringify({ error: 'SERVICE_UNAVAILABLE', message: 'x' }), { status: 503, headers: { 'content-type': 'application/json' } })
          : new Response(JSON.stringify({ id: 'qr-1', status: 'new', created_at: '2026-12-09T10:00:00Z' }), { status: 201, headers: { 'content-type': 'application/json' } }),
    })
    const el = await ready(s)
    toReview(el)
    await settle()
    click(button(el, 'Request a quote'))
    await settle()
    fill(el, 'name', 'Olena')
    fill(el, 'email', 'o@example.com')
    await send(el)
    await send(el)
    fill(el, 'comment', 'Call first')
    fail = false
    await send(el)
    const keys = s.quoteRequests.map((r) => r.headers.get('idempotency-key'))
    expect(keys).toHaveLength(3)
    expect(keys[0]).toMatch(/^[A-Za-z0-9._:-]{16,255}$/)
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).not.toBe(keys[0])
  })

  it('sends once when submitted twice in a row', async () => {
    const s = stack()
    const el = await ready(s)
    toReview(el)
    await settle()
    click(button(el, 'Request a quote'))
    await settle()
    fill(el, 'name', 'A')
    fill(el, 'email', 'a@example.com')
    const form = $(el, 'form') as HTMLFormElement
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await settle(60)
    expect(s.quoteRequests).toHaveLength(1)
  })
})
