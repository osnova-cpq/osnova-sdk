// Rule 276 and 296: the hosted loader defines the element after its own script tag has run, so a page may have set properties on the
// element already. They must reach the element.
import { describe, expect, it } from 'vitest'
import { define } from '../src/index'

describe('properties set before the element is defined', () => {
  it('are applied when it is upgraded', () => {
    const el = document.createElement('osnova-late') as unknown as Record<string, unknown> & HTMLElement
    el.catalog = 'c1'
    el.locale = 'uk'
    el.basket = true
    document.body.append(el)
    define('osnova-late')
    expect(el.getAttribute('catalog')).toBe('c1')
    expect(el.getAttribute('locale')).toBe('uk')
    expect(el.hasAttribute('basket')).toBe(true)
    el.catalog = 'c2'
    expect(el.getAttribute('catalog')).toBe('c2')
    el.remove()
  })
})
