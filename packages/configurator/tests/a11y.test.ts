// @vitest-environment jsdom
// B7: Accessibility — focus retention across redraws, polite/assertive live regions, 44 px coarse-pointer targets, light/dark themes.
import { afterEach, describe, expect, it } from 'vitest'
import { $, click, mount, settle, stack } from './helpers'
import { CSS } from '../src/styles'
import { MEDIA_CSS } from '../src/media-styles'

afterEach(() => {
  document.body.replaceChildren()
})

describe('accessibility (B7)', () => {
  it('retains focus on controls (breakdown summary, radio options) across redraws', async () => {
    const el = await mount(stack())
    for (const code of ['small', 'steel', 'cover']) {
      click($(el, `input[value="${code}"]`)!)
      await settle()
    }
    const summary = $(el, 'details.breakdown summary') as HTMLElement
    expect(summary.getAttribute('data-focus')).toBe('price-breakdown')
    summary.focus()
    expect(el.shadowRoot!.activeElement).toBe(summary)

    // Locale switch forces a full redraw — focus must remain on the breakdown summary
    el.setAttribute('locale', 'uk')
    await settle()
    expect(el.shadowRoot!.activeElement?.getAttribute('data-focus')).toBe('price-breakdown')
  })

  it('exposes polite live regions for status and price updates and leaves no inline style attributes', async () => {
    const el = await mount(stack())
    expect($(el, '[part="price"]')?.getAttribute('aria-live')).toBe('polite')
    expect($(el, '[role="status"]')).not.toBeNull()
    expect(el.shadowRoot!.querySelectorAll('[style]').length).toBe(0)
  })

  it('enforces 44 px touch targets on coarse pointers in CSS and MEDIA_CSS', () => {
    expect(CSS).toContain('pointer:coarse')
    expect(CSS).toContain('min-height:44px')
    expect(CSS).toContain('min-width:44px')
    expect(CSS).toContain('details.breakdown summary')
    expect(CSS).toContain('.unblock-btn')
    expect(CSS).toContain('.step-arrow')
    expect(MEDIA_CSS).toContain('min-width:44px;min-height:44px')
  })

  it('supports both light and dark themes via CSS custom properties with no hardcoded light-only text', async () => {
    const el = await mount(stack())
    el.style.setProperty('--osnova-color-bg', '#111827')
    el.style.setProperty('--osnova-color-text', '#f9fafb')
    el.style.setProperty('--osnova-color-accent', '#60a5fa')
    el.style.setProperty('--osnova-color-accent-text', '#0f172a')
    el.style.setProperty('--osnova-color-border', '#374151')
    el.style.setProperty('--osnova-color-muted', '#9ca3af')
    expect(CSS).toContain('var(--osnova-color-bg')
    expect(CSS).toContain('var(--osnova-color-text')
    expect(CSS).toContain('var(--osnova-color-border')
    expect(CSS).toContain('var(--osnova-color-muted')
    expect(el.shadowRoot!.querySelectorAll('[style]').length).toBe(0)
  })
})
