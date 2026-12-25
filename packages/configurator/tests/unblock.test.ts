// @vitest-environment jsdom
import doc from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import { afterEach, describe, expect, it, vi } from 'vitest'
import { $, click, mount, settle, stack, type Body, VERSION } from './helpers'

async function waitForPanel(el: HTMLElement, key = 'material:plastic'): Promise<Element> {
  let panel: Element | null = null
  await vi.waitFor(() => {
    panel = $(el, `[data-unblock-panel="${key}"]`)
    expect(panel).not.toBeNull()
    expect(panel?.getAttribute('role')).not.toBe('status')
  })
  return panel!
}

function unblockReply(req: Body): Body {
  const sel = new Map<number, number[]>()
  for (const [f, o] of (req.selections ?? []) as [number, number][]) {
    sel.set(f, [...(sel.get(f) ?? []), o])
  }
  const hasSmall = sel.get(0)?.includes(0) ?? false
  const hasPlastic = sel.get(1)?.includes(3) ?? false
  const domains: [number, number[]][] = [
    [0, hasPlastic ? [1] : [0, 1]],
    [1, hasSmall ? [2] : [2, 3]],
    [2, [4, 5, 6]],
    [3, [7, 8]],
  ]
  const missing = [0, 1, 2].filter((f) => !(sel.get(f)?.length))
  const complete = missing.length === 0
  return {
    v: 1,
    ruleset_version: VERSION,
    status: 'valid',
    complete,
    can_finalize: complete,
    domains,
    chosen: [[2, sel.get(2) ?? []]],
    defaults_applied: [],
    notices: { entries: [], truncated: false },
    nested: [],
    ...(hasSmall ? { why: { entries: [{ feature: 1, option: 3, reason: 'EXCLUDED_BY_SELECTION', by_feature: 0, by_option: 0, rule: null }], truncated: false } } : {}),
    hidden: { features: hasPlastic ? [3] : [], numbers: [] },
    missing: { features: missing, truncated: false },
    ...(complete ? { price: { currency: 'EUR', lines: [[0, 145000]], total: 145000, recurring: [] } } : {}),
  }
}

describe('<osnova-configurator> unblock blocked option (Package P3)', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('blocks an option, resolves on explicit click, shows patch and engine total, and applies into a valid configuration', async () => {
    const s = stack({ reply: unblockReply })
    const el = await mount(s, { locale: 'en' })

    // Choose Small (option 0 on feature 0) and an extra, so the configuration is complete once size and material are set
    const small = $(el, 'input[name="q0"][value="small"]') as HTMLInputElement
    small.checked = true
    small.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()

    const extra = $(el, 'input[name="q2"][value="cover"]') as HTMLInputElement
    expect(extra).not.toBeNull()
    extra.checked = true
    extra.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()

    // Plastic (material:plastic) is unavailable and offers "How to choose this?" without running resolve calls yet
    const evalsBefore = s.evaluates.length
    const btn = $(el, 'button[data-unblock="material:plastic"]')
    expect(btn).not.toBeNull()
    expect(btn?.textContent).toBe('How to choose this?')
    expect(s.evaluates.length).toBe(evalsBefore)

    // Explicit click runs resolve (<= 3 calls) and displays plain-word patch + engine total
    click(btn!)
    const panel = await waitForPanel(el)
    expect(s.evaluates.length - evalsBefore).toBeLessThanOrEqual(3)
    expect(panel.textContent).toContain('change Size to Large')
    expect(panel.textContent).toContain('New total:')

    // Apply selects Plastic and switches Size to Large in a valid configuration
    const applyBtn = $(el, 'button[data-unblock-apply="material:plastic"]')
    expect(applyBtn?.textContent).toBe('Apply')
    click(applyBtn!)
    await settle(40)

    expect(el.configuration?.status).toBe('valid')
    expect(el.configuration?.features.material?.selected).toContain('plastic')
    expect(el.configuration?.features.size?.selected).toContain('large')
  })

  it('mid-way: changes only the blocking question and leaves the questions the buyer has not answered', async () => {
    const s = stack({ reply: unblockReply })
    const el = await mount(s, { locale: 'en' })
    const small = $(el, 'input[name="q0"][value="small"]') as HTMLInputElement
    small.checked = true
    small.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()

    click($(el, 'button[data-unblock="material:plastic"]')!)
    const panel = await waitForPanel(el)
    expect(panel.textContent).toContain('change Size to Large')
    expect(panel.textContent).not.toContain('Extras')
    // incomplete: the engine gives no total, so none is shown
    expect(panel.textContent).not.toContain('New total:')

    click($(el, 'button[data-unblock-apply="material:plastic"]')!)
    await settle(40)
    expect(el.configuration?.features.material?.selected).toContain('plastic')
    expect(el.configuration?.features.extras?.selected ?? []).toEqual([])
  })

  it('Cancel closes the suggestion without mutating answers', async () => {
    const s = stack({ reply: unblockReply })
    const el = await mount(s, { locale: 'en' })
    const small = $(el, 'input[name="q0"][value="small"]') as HTMLInputElement
    small.checked = true
    small.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()

    click($(el, 'button[data-unblock="material:plastic"]')!)
    await waitForPanel(el)

    click($(el, 'button[data-unblock-cancel="material:plastic"]')!)
    await settle()
    expect($(el, '[data-unblock-panel="material:plastic"]')).toBeNull()
    expect(el.configuration?.features.size?.selected).toContain('small')
    expect(el.configuration?.features.material?.selected ?? []).not.toContain('plastic')
  })

  it('uses storefront Ukrainian wording when locale="uk"', async () => {
    const s = stack({ reply: unblockReply })
    const el = await mount(s, { locale: 'uk' })
    const small = $(el, 'input[name="q0"][value="small"]') as HTMLInputElement
    small.checked = true
    small.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()

    const btn = $(el, 'button[data-unblock="material:plastic"]')
    expect(btn?.textContent).toBe('Як вибрати цей варіант?')
    click(btn!)
    const panel = await waitForPanel(el)
    expect(panel.textContent).toContain('змінити «Size» на «Large»')
    expect($(el, 'button[data-unblock-apply="material:plastic"]')?.textContent).toBe('Застосувати')
    expect($(el, 'button[data-unblock-cancel="material:plastic"]')?.textContent).toBe('Скасувати')
  })

  it('EXCLUDED_BY_NUMBER shows one sentence naming the number question and performs no value search', async () => {
    const s = stack({
      document: {
        ...doc,
        numbers: [{ idx: 0, code: 'width_mm', name: 'Width', unit: 'mm', scale: 0, display: 'number', min: 400, max: 2400, step: 10, required: false }],
      },
      reply: (req) => ({
        ...unblockReply(req),
        domains: [
          [0, [0, 1]],
          [1, [2]],
          [2, [4, 5, 6]],
          [3, [7, 8]],
        ],
        why: {
          entries: [{ feature: 1, option: 3, reason: 'EXCLUDED_BY_NUMBER', by_feature: 1, by_option: null, by_number: 0, rule: null }],
          truncated: false,
        },
      }),
    })
    const el = await mount(s, { locale: 'en' })
    const evalsBefore = s.evaluates.length
    const btn = $(el, 'button[data-unblock="material:plastic"]')
    expect(btn).not.toBeNull()
    click(btn!)
    const panel = await waitForPanel(el)
    expect(panel.textContent).toContain('To choose this option, change Width.')
    expect($(el, 'button[data-unblock-apply="material:plastic"]')).toBeNull()
    expect(s.evaluates.length - evalsBefore).toBe(0)
  })
})
