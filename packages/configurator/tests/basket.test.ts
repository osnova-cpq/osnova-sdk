import { afterEach, describe, expect, it } from 'vitest'
import { $, $$, click, mount, settle, stack, text, type, KEY } from './helpers'

afterEach(() => {
  document.body.replaceChildren()
})

const pick = async (el: HTMLElement, code: string) => {
  click($$(el, 'input').find((i) => (i as HTMLInputElement).value === code) as HTMLInputElement)
  await settle()
}
const toReview = (el: HTMLElement) => click(($(el, 'button[data-focus="next"]') ?? $$(el, 'button.step').at(-1)) as HTMLElement)
const button = (el: HTMLElement, label: string) => $$(el, 'button').find((b) => b.textContent === label) as HTMLElement
const loader = () => import('../src/basket')

async function ready(s: ReturnType<typeof stack>, attrs: Record<string, string> = { basket: '1' }) {
  const el = await mount(s, attrs, (e) => { e.basketLoader = loader })
  for (const code of ['small', 'steel', 'cover']) await pick(el, code)
  toReview(el)
  await settle(120)
  return el
}

describe('basket', () => {
  it('without the attribute nothing of it is drawn and the loader is never called', async () => {
    const s = stack()
    let loaded = 0
    const el = await mount(s, {}, (e) => { e.basketLoader = async () => { loaded++; return loader() } })
    for (const code of ['small', 'steel', 'cover']) await pick(el, code)
    toReview(el)
    await settle()
    expect(loaded).toBe(0)
    expect(button(el, 'Add to basket')).toBeUndefined()
    expect(button(el, 'Request a quote')).toBeDefined()
    expect(s.orders).toHaveLength(0)
  })

  it('adds, changes the quantity, edits in place keeping it, drops a position, and draws only what /v1/orders/evaluate says', async () => {
    const s = stack()
    const changes: any[] = []
    const el = await ready(s)
    el.addEventListener('osnova-basket-change', (e: any) => changes.push(e.detail))
    type($(el, '[data-focus="basket-label"]') as HTMLInputElement, 'Front window')
    type($(el, '[data-focus="basket-quantity"]') as HTMLInputElement, '2')
    click(button(el, 'Add to basket'))
    await settle()
    expect(s.orders).toHaveLength(1)
    expect(s.orders[0]!.positions[0].quantity).toBe(2)
    expect(s.orders[0]!.positions[0].selections).toEqual([[0, 0], [1, 2], [2, 4]])
    expect(text(el)).toContain('Front window')
    expect(text(el)).toContain('7,820')
    expect(changes.at(-1).size).toBe(1)
    expect(changes.at(-1).total.minor).toBe('782000')
    click(button(el, 'Add to basket'))
    await settle()
    expect(s.orders.at(-1)!.positions).toHaveLength(2)
    const qty = $(el, '[data-focus="basket-qty-0"]') as HTMLInputElement
    qty.value = '5'
    qty.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(s.orders.at(-1)!.positions.map((p: any) => p.quantity)).toEqual([5, 1])
    click($(el, '[data-position-edit="0"]') as HTMLElement)
    await settle()
    toReview(el)
    await settle()
    expect(text(el)).toContain('Editing Front window')
    click(button(el, 'Save changes'))
    await settle()
    expect(s.orders.at(-1)!.positions.map((p: any) => p.quantity)).toEqual([5, 1])
    click($(el, '[data-position-remove="1"]') as HTMLElement)
    await settle()
    expect(s.orders.at(-1)!.positions).toHaveLength(1)
    expect(changes.at(-1).size).toBe(1)
    expect(JSON.stringify(s.orders)).not.toContain(KEY)
  })

  it('sends one quote request with every position, and keeps the basket and the buyer when it is refused', async () => {
    let refuse = true
    const s = stack({
      quote: () => refuse
        ? new Response(JSON.stringify({ error: 'INVALID_CONFIGURATION', message: 'x', position: 1 }), { status: 422, headers: { 'content-type': 'application/json' } })
        : new Response(JSON.stringify({ id: 'qr-9', status: 'new', created_at: '2026-12-10T10:00:00Z' }), { status: 201, headers: { 'content-type': 'application/json' } }),
    })
    const el = await ready(s)
    click(button(el, 'Add to basket')); await settle()
    click(button(el, 'Add to basket')); await settle()
    click(button(el, 'Request a quote')); await settle()
    type($(el, '[data-focus="buyer-name"]') as HTMLInputElement, 'Olena')
    type($(el, '[data-focus="buyer-email"]') as HTMLInputElement, 'o@example.com')
    const send = async () => { ;($(el, 'form') as HTMLFormElement).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await settle(40) }
    await send()
    expect(s.quoteRequests).toHaveLength(1)
    expect(s.quoteRequests[0]!.body.positions).toHaveLength(2)
    expect(s.quoteRequests[0]!.body.request).toEqual({ context: { region: 'EU', currency: 'EUR' } })
    expect(text(el)).toContain('Item 2: ')
    expect(($(el, '[data-focus="buyer-name"]') as HTMLInputElement).value).toBe('Olena')
    expect($$(el, '[data-position]')).toHaveLength(2)
    refuse = false
    const sent: any[] = []
    el.addEventListener('osnova-quote-requested', (e: any) => sent.push(e.detail))
    await send()
    expect(s.quoteRequests).toHaveLength(2)
    expect(sent).toEqual([{ id: 'qr-9' }])
    expect(text(el)).toContain('qr-9')
  })

  it('keeps nothing in storage and uses no inline style or script', async () => {
    const s = stack()
    const el = await ready(s)
    click(button(el, 'Add to basket')); await settle()
    expect([globalThis.localStorage?.length ?? 0, globalThis.sessionStorage?.length ?? 0, document.cookie]).toEqual([0, 0, ''])
    expect(el.shadowRoot!.querySelectorAll('[style], script').length).toBe(0)
    expect(s.calls.every((c) => c.init?.credentials === 'omit')).toBe(true)
  })

  it('adds from any step without visiting Review, shows "N questions left", renames inline and steps quantity', async () => {
    const s = stack()
    const changes: any[] = []
    const el = await mount(s, { basket: '1' }, (e) => {
      e.basketLoader = loader
      e.addEventListener('osnova-basket-change', (ev: any) => changes.push(ev.detail))
    })
    await settle(60)
    // Incomplete -> button names remaining questions and jumps to first one
    const mainBtn = () => $(el, '[data-focus="basket-main-action"]') as HTMLButtonElement
    expect(mainBtn().textContent).toBe('3 questions left')
    click(mainBtn())
    await settle()

    // Complete all questions without clicking Review
    for (const code of ['small', 'steel', 'cover']) await pick(el, code)
    expect(mainBtn().textContent).toBe('Add to basket')
    click(mainBtn())
    await settle(60)
    expect(text(el)).toContain('Added to basket.')
    expect($(el, '[data-focus="basket-open-drawer"]')?.textContent).toBe('Basket (1)')

    // Open basket drawer from step 1, rename inline (0 extra /v1/orders/evaluate calls), and step quantity +
    const ordersBefore = s.orders.length
    click($(el, '[data-focus="basket-open-drawer"]') as HTMLElement)
    await settle()
    const nameInput = $(el, '[data-focus="basket-name-0"]') as HTMLInputElement
    expect(nameInput).not.toBeNull()
    type(nameInput, 'Kitchen')
    expect(s.orders.length).toBe(ordersBefore)
    expect(changes.at(-1).positions[0].label).toBe('Kitchen')

    click($(el, 'button[aria-label="More of Kitchen"]') as HTMLElement)
    await settle(40)
    expect(s.orders.at(-1)!.positions[0].quantity).toBe(2)

    // Edit in place shows editing banner and "Update position"
    click($(el, '[data-position-edit="0"]') as HTMLElement)
    await settle(40)
    expect(text(el)).toContain('You are changing position 1.')
    expect(mainBtn().textContent).toBe('Update position')
  })

  it('updates open basket dialog text live on locale switch and returns focus on close', async () => {
    const s = stack()
    const el = await mount(s, { basket: '1' }, (e) => { e.basketLoader = loader })
    await settle(60)
    for (const code of ['small', 'steel', 'cover']) await pick(el, code)
    click($(el, '[data-focus="basket-main-action"]') as HTMLElement)
    await settle(60)
    const openBtn = () => $(el, '[data-focus="basket-open-drawer"]') as HTMLButtonElement
    openBtn().focus()
    click(openBtn())
    await settle()
    const dialog = $(el, 'dialog.basket-dialog') as HTMLDialogElement
    expect(dialog).not.toBeNull()
    expect(dialog.getAttribute('aria-label')).toBe('Your basket')

    // Live locale switch translates header, close button, and body
    el.setAttribute('locale', 'uk')
    await settle()
    expect(dialog.getAttribute('aria-label')).toBe('Ваш кошик')
    expect(dialog.textContent).toContain('Ваш кошик')
    expect(dialog.textContent).toContain('Закрити')

    // Closing dialog returns focus to the basket drawer trigger button
    const closeBtn = $$(el, 'dialog.basket-dialog button').find((b) => b.textContent === 'Закрити') as HTMLButtonElement
    if (typeof dialog.close === 'function') {
      click(closeBtn)
    } else {
      dialog.dispatchEvent(new Event('close'))
    }
    await settle()
    expect(el.shadowRoot!.activeElement).toBe(openBtn())
  })
})

describe('copy link', () => {
  it('copies the page address with the configuration, confirms it, and falls back to a field', async () => {
    const el = await mount(stack())
    for (const code of ['small', 'steel', 'cover']) await pick(el, code)
    toReview(el)
    await settle()
    const written: string[] = []
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => { written.push(t) } }, configurable: true })
    click(button(el, 'Copy link'))
    await settle()
    expect(written).toHaveLength(1)
    expect(written[0]).toContain(`?${el.currentLink}`)
    expect(text(el)).toContain('Link copied.')
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw new Error('denied') } }, configurable: true })
    click(button(el, 'Link copied.'))
    await settle()
    expect(($(el, '[data-focus="link-text"]') as HTMLInputElement).value).toContain(el.currentLink)
  })

  it('is in Ukrainian for locale uk', async () => {
    const el = await mount(stack(), { locale: 'uk' })
    for (const code of ['small', 'steel', 'cover']) await pick(el, code)
    toReview(el)
    await settle()
    expect(button(el, 'Скопіювати посилання')).toBeDefined()
  })
})
