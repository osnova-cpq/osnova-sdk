import { afterEach, describe, expect, it, vi } from 'vitest'
import { CSS } from '../src/styles'
import { $$, click, mount, settle, stack } from './helpers'

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('isolation (shadow DOM, no storage, no inline code or style)', () => {
  it('keeps everything inside a shadow root: the page sees only the host, and no style leaks into the page head', async () => {
    const before = document.head.querySelectorAll('style').length
    const el = await mount(stack())
    expect(el.shadowRoot).toBeTruthy()
    expect(document.body.querySelectorAll('fieldset, button, input').length).toBe(0)
    expect(el.children.length).toBe(0)
    expect(document.head.querySelectorAll('style').length).toBe(before)
  })

  it('does not let the page style the inside: a page rule for buttons and inputs has no element to reach', async () => {
    const page = document.createElement('style')
    page.textContent = 'button{display:none!important} input{display:none!important}'
    document.head.append(page)
    const el = await mount(stack())
    // jsdom does not cascade across shadow roots; the structural guarantee is that the buttons live in the shadow tree only
    expect(document.querySelectorAll('button').length).toBe(0)
    expect($$(el, 'input').length).toBeGreaterThan(0)
    page.remove()
  })

  it('writes no cookie and uses no web storage, through a full journey including a quote request', async () => {
    const cookies = vi.spyOn(document, 'cookie', 'set')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const el = await mount(stack())
    for (const code of ['small', 'steel', 'cover']) {
      click($$(el, 'input').find((i) => (i as HTMLInputElement).value === code) as HTMLInputElement)
      await settle()
    }
    expect(cookies).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
    expect(document.cookie).toBe('')
  })

  it('draws no inline style attribute, no inline event handler attribute and no script element', async () => {
    const el = await mount(stack())
    const html = el.shadowRoot!.innerHTML
    expect(html).not.toMatch(/\sstyle=/i)
    expect(html).not.toMatch(/\son[a-z]+=/i)
    expect(html).not.toMatch(/<script/i)
  })

  it('themes through CSS custom properties and ::part names, which the stylesheet reads and the markup exposes', async () => {
    const el = await mount(stack())
    for (const code of ['small', 'steel', 'cover']) {
      click($$(el, 'input').find((i) => (i as HTMLInputElement).value === code) as HTMLInputElement)
      await settle()
    }
    for (const prop of ['--osnova-color-text', '--osnova-color-bg', '--osnova-color-accent', '--osnova-color-accent-text', '--osnova-color-border', '--osnova-color-muted', '--osnova-color-danger', '--osnova-radius', '--osnova-font', '--osnova-gap']) {
      expect(CSS).toContain(prop)
    }
    const parts = new Set($$(el, '[part]').flatMap((n) => (n.getAttribute('part') ?? '').split(' ')))
    const core = ['root', 'stepper', 'step', 'question', 'button', 'primary', 'price', 'total', 'picture', 'drawing', 'form', 'basket', 'media', 'nav']
    for (const part of parts) expect(core).toContain(part)
    for (const part of ['root', 'question', 'price', 'total']) expect(parts.has(part)).toBe(true)
  })

  it('attaches the shadow root with delegatesFocus enabled', async () => {
    const attach = vi.spyOn(HTMLElement.prototype, 'attachShadow')
    await mount(stack())
    expect(attach).toHaveBeenCalledWith({ mode: 'open', delegatesFocus: true })
  })
})
