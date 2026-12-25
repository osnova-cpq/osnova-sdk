// @vitest-environment jsdom
// The visual review of 2026-12-25: a redraw keeps the nodes that stay, what the engine settled is drawn as chosen, and an invalid
// reply does not wipe what the buyer sees.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { h, redraw } from '../src/dom'
import { $, $$, click, defaultReply, mount, settle, stack } from './helpers'

afterEach(() => document.body.replaceChildren())

describe('redraw', () => {
  const list = (...items: string[]) => h('ul', {}, ...items.map((x) => h('li', { id: x }, x)))

  it('keeps the nodes that stay, takes out those that went and puts new ones in their place', () => {
    const at = h('div', {}, list('a', 'b', 'd'))
    const [a, , d] = at.querySelectorAll('li')
    redraw(at, [list('a', 'c', 'd')])
    expect([...at.querySelectorAll('li')].map((x) => x.id)).toEqual(['a', 'c', 'd'])
    expect(at.querySelector('#a')).toBe(a)
    expect(at.querySelector('#d')).toBe(d)
  })

  it('gives a kept node its newest handler, once, and none when the new one has none', () => {
    const [first, second] = [vi.fn(), vi.fn()]
    const at = h('div', {}, h('button', { onclick: first }, 'x'))
    const b = at.querySelector('button')!
    redraw(at, [h('button', { onclick: second }, 'y')])
    b.click()
    redraw(at, [h('button', {}, 'z')])
    b.click()
    redraw(at, [h('button', { onclick: second }, 'y')])
    b.click()
    expect([first.mock.calls.length, second.mock.calls.length, b.textContent]).toEqual([0, 2, 'y'])
  })

  it('sets what a field holds, not only its attributes', () => {
    const at = h('div', {}, h('input', { type: 'text', value: 'a' }), h('input', { type: 'checkbox', checked: true }), h('select', {}, h('option', { value: '1' }), h('option', { value: '2', selected: true })))
    const [field, box] = at.querySelectorAll('input')
    field!.value = 'typed'
    redraw(at, [h('input', { type: 'text', value: 'b' }), h('input', { type: 'checkbox' }), h('select', {}, h('option', { value: '1', selected: true }), h('option', { value: '2' }))])
    expect([field!.value, box!.checked, at.querySelector('select')!.value]).toEqual(['b', false, '1'])
  })
})

describe('what is drawn as chosen', () => {
  const checked = (el: HTMLElement) => $$(el, 'input[value]:checked').map((i) => (i as HTMLInputElement).value)

  it('a default the engine applied, unless the engine still asks the question', async () => {
    const reply = (missing: number[]) => (req: any) => ({ ...defaultReply(req), missing: { features: missing, truncated: false }, defaults_applied: [[0, 1]] })
    expect(checked(await mount(stack({ reply: reply([1, 2]) })))).toEqual(['large'])
    document.body.replaceChildren()
    expect(checked(await mount(stack({ reply: reply([0, 1, 2]) })))).toEqual([])
  })

  it('an invalid reply leaves the answers and the defaults on screen', async () => {
    const el = await mount(stack({ reply: (req) => (req.selections.some(([f]: number[]) => f === 1)
      ? { v: 1, ruleset_version: defaultReply(req).ruleset_version, status: 'invalid', complete: false, can_finalize: false, conflicts: { entries: [], truncated: false } }
      : { ...defaultReply(req), missing: { features: [1, 2], truncated: false }, defaults_applied: [[0, 1]] }) }))
    click($(el, 'input[value="plastic"]')!)
    await settle()
    expect(checked(el)).toEqual(['large', 'plastic'])
  })

  it('a list the buyer empties is not filled with its default again', async () => {
    const s = stack({ reply: (req) => ({ ...defaultReply(req), missing: { features: [], truncated: false }, defaults_applied: (req.left_empty ?? []).includes(2) || req.selections.length ? [] : [[2, 4]] }) })
    const el = await mount(s)
    expect(checked(el)).toEqual(['cover'])
    click($(el, 'input[value="cover"]')!)
    await settle()
    expect(s.evaluates.at(-1)!.left_empty).toContain(2)
    expect(checked(el)).toEqual([])
  })
})
