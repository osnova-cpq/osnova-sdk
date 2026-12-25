// Rule 305: a catalog whose prices are without VAT says so beside every price the element shows, and no other catalog changes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import doc from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import { $, $$, click, mount, settle, stack, type StackOptions } from './helpers'

// jsdom measures nothing: tell the element it is narrow, where the total stays in view beside the way on
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 400 })
  vi.stubGlobal('ResizeObserver', class { #tell: () => void; constructor(tell: () => void) { this.#tell = tell } observe() { this.#tell() } disconnect() { /* nothing */ } })
})
afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
})

const pick = async (el: HTMLElement, code: string) => {
  click($$(el, 'input').find((i) => (i as HTMLInputElement).value === code) as HTMLInputElement)
  await settle()
}

const withTax = (price_tax: string | undefined): StackOptions => ({ document: price_tax === undefined ? doc : { ...doc, price_tax } })

/** A complete configuration on the review step, with one position in the basket. */
async function shown(price_tax: string | undefined, attrs: Record<string, string> = {}) {
  const s = stack(withTax(price_tax))
  const completes: any[] = []
  const el = await mount(s, { basket: '1', ...attrs }, (e) => {
    e.basketLoader = () => import('../src/basket')
    e.addEventListener('osnova-complete', (event: any) => completes.push(event.detail))
  })
  for (const code of ['small', 'steel', 'cover']) await pick(el, code)
  click(($(el, 'button[data-focus="next"]') ?? $$(el, 'button.step').at(-1)) as HTMLElement)
  await settle(120)
  click($(el, 'button[data-focus="basket-add"]') as HTMLElement)
  await settle(120)
  return { el, completes }
}

const texts = (el: HTMLElement) => ({
  total: $(el, '[part="price"] [part="total"]')?.textContent,
  sum: $(el, '.sum')?.textContent,
  basket: $(el, '[part="basket"] [part="total"]')?.textContent,
})

describe('prices without VAT (rule 305)', () => {
  it('says so beside the price, the sum that stays in view and the order total, and leaves the event amounts bare', async () => {
    const { el, completes } = await shown('excluded')
    const t = texts(el)
    expect(t.total).toMatch(/1,234\.50 without VAT$/)
    expect(t.sum).toMatch(/1,234\.50 without VAT$/)
    expect(t.basket).toMatch(/^Order total: .*7,820\.00 without VAT$/)
    expect(completes[0].total.formatted).not.toContain('VAT')
  })

  it('speaks Ukrainian', async () => {
    const { el } = await shown('excluded', { locale: 'uk' })
    for (const x of Object.values(texts(el))) expect(x).toMatch(/без ПДВ$/)
  })

  it.each([
    ['a catalog that does not say', undefined],
    ['a value this build does not know', 'reverse_charge'],
  ])('adds nothing for %s', async (_, value) => {
    const { el } = await shown(value)
    for (const x of Object.values(texts(el))) expect(x).toBeDefined()
    expect(el.shadowRoot!.textContent).not.toContain('without VAT')
    expect($(el, '.vat')).toBeNull()
  })
})

describe('prices with VAT (rule 306)', () => {
  it.each([
    ['en', 'with VAT'],
    ['uk', 'з ПДВ'],
  ])('says so in %s beside the price, the sum in view and the order total, with the amounts the engine gave', async (locale, label) => {
    const { el } = await shown('included', { locale })
    const t = texts(el)
    for (const x of Object.values(t)) expect(x).toMatch(new RegExp(` ${label}$`))
    if (locale === 'en') {
      expect(t.total).toMatch(/1,234\.50 with VAT$/)
      expect(t.basket).toMatch(/^Order total: .*7,820\.00 with VAT$/)
    }
  })
})
