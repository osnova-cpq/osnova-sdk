// @vitest-environment jsdom
// A3: Conflicts (incl. formula-rule reads), missing answers, multi-choice short/finish, number & text refusals, and warning/info
// notices stand beside their question on non-review steps AND in one StatusPanel with clickable "Go to" links and a live region.
import doc from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import { afterEach, describe, expect, it } from 'vitest'
import { $, $$, click, mount, settle, stack, text, VERSION } from './helpers'

const STEPPED_DOC = {
  ...doc,
  numbers: [{ idx: 0, code: 'width', name: 'Width', unit: 'mm', scale: 0, min: 400, max: 2000, step: 10, default: null, required: true, display: 'number', help: null }],
  texts: [{ idx: 0, code: 'label', name: 'Label', form: 'short', max_length: 10, required: false, default: null, constraint: 'code', placeholder: null, help: null }],
  rules: [
    ...doc.rules,
    { idx: 1, kind: 'warning', severity: 'warning', message: 'Check outdoor exposure.', if: { feature_idx: 0, option_idx: 0 } },
    { idx: 2, kind: 'info', severity: 'info', message: 'Lead time may increase.', then: { feature_idx: 1, option_idx: 3 } },
  ],
  formula_rules: [{ idx: 10, kind: 'assert', severity: 'error', message: 'Width is too small for this size.', numbers: [0], features: [0] }],
  layout: {
    steps: [
      { id: 's1', title: 'Dimensions', help: null, default_view: null, sections: [{ id: 'sec1', title: '', help: null, groups: [{ id: 'g1', title: '', help: null, features: [{ feature_idx: 0, control: null }, { feature_idx: null, number_idx: 0, control: null }] }] }] },
      { id: 's2', title: 'Options', help: null, default_view: null, sections: [{ id: 'sec2', title: '', help: null, groups: [{ id: 'g2', title: '', help: null, features: [{ feature_idx: 1, control: null }, { feature_idx: 2, control: null }, { feature_idx: null, text_idx: 0, control: null }] }] }] },
    ],
  },
}

describe('<osnova-configurator> notices and problems (A3)', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it('shows warning and info notices beside their questions on non-review steps and in StatusPanel', async () => {
    const s = stack({
      document: STEPPED_DOC,
      reply: () => ({
        v: 1,
        ruleset_version: VERSION,
        status: 'valid',
        complete: false,
        can_finalize: false,
        domains: [[0, [0, 1]], [1, [2, 3]], [2, [4, 5, 6]], [3, [7, 8]]],
        chosen: [[2, [4]]],
        defaults_applied: [],
        notices: {
          entries: [
            { rule: 1, severity: 'warning' },
            { rule: 2, severity: 'info' },
          ],
          truncated: false,
        },
        nested: [],
        hidden: { features: [], numbers: [] },
        missing: { features: [1], truncated: false },
        missing_numbers: [0],
      }),
    })
    const el = await mount(s, { locale: 'en' })

    // Warning notice is visible right beside Size on step 1 (not hidden until Review)
    const sizeQ = $(el, '[data-q="size"]')!
    expect(sizeQ.textContent).toContain('Check outdoor exposure.')

    // Info notice for Material (step 2) is shown in the StatusPanel on step 1 with a Go to link
    const panel = $(el, '[data-testid="status-panel"]')!
    expect(panel.textContent).toContain('Needs your attention')
    expect(panel.textContent).toContain('There are 3 things to look at')
    expect(panel.textContent).toContain('Lead time may increase.')
    expect($(el, '[data-testid="status-live"]')!.textContent).toBe('There are 3 things to look at')

    // Clicking "Go to Material" jumps to step 2 and focuses Material
    const goMat = $$(el, '[data-testid="status-panel"] button').find((b) => b.textContent === 'Go to Material')!
    click(goMat)
    await settle(20)
    expect($(el, '[data-q="material"]')).not.toBeNull()
    expect($(el, '[data-q="material"]')!.textContent).toContain('Lead time may increase.')
  })

  it('deduplicates formula conflicts, links both number and feature questions, and warns once on Next', async () => {
    const s = stack({
      document: STEPPED_DOC,
      reply: () => ({
        v: 1,
        ruleset_version: VERSION,
        status: 'invalid',
        conflicts: [
          { selections: [[0, 0]], rules: [10], empty_feature: 0, truncated: false },
          { selections: [[0, 0]], rules: [10], empty_feature: 0, truncated: false },
        ],
      }),
    })
    const el = await mount(s, { locale: 'en' })

    // Shown once in StatusPanel with links to both Width and Size
    const panel = $(el, '[data-testid="status-panel"]')!
    expect(panel.querySelectorAll('li[data-kind="conflict"]')).toHaveLength(1)
    expect(panel.textContent).toContain('Width is too small for this size.')
    expect(panel.textContent).toContain('Go to Width')
    expect(panel.textContent).toContain('Go to Size')

    // First Next click warns with ErrorSummary above questions and stays on step 1
    click($(el, '[data-focus="next"]')!)
    await settle(20)
    expect($(el, '[data-focus="error-summary"]')).not.toBeNull()
    expect(text(el)).toContain('Problems on this step: 1. You can still continue')
    expect($(el, '[data-q="size"]')).not.toBeNull()

    // Second Next click proceeds freely to step 2
    click($(el, '[data-focus="next"]')!)
    await settle(20)
    expect($(el, '[data-q="material"]')).not.toBeNull()
  })

  it('uses storefront Ukrainian plural forms and number/text refusal wording', async () => {
    const s = stack({
      document: STEPPED_DOC,
      reply: (req) => ({
        v: 1,
        ruleset_version: VERSION,
        status: 'valid',
        complete: false,
        can_finalize: false,
        domains: [[0, [0, 1]], [1, [2, 3]], [2, [4, 5, 6]], [3, [7, 8]]],
        chosen: [[2, []]],
        defaults_applied: [],
        notices: { entries: [], truncated: false },
        nested: [],
        hidden: { features: [], numbers: [] },
        missing: { features: [0, 1], truncated: false },
        missing_numbers: [0],
        ...(req.numbers?.length ? {} : {}),
      }),
    })
    const el = await mount(s, { locale: 'uk' })
    expect($(el, '[data-testid="status-live"]')!.textContent).toBe('4 запитання потребують вашої уваги')
    expect(text(el)).toContain('Потребує уваги')
    expect(text(el)).toContain('Для «Width» ще потрібна відповідь.')
    expect(text(el)).toContain('«Extras»: виберіть щонайменше 1 (вибрано 0).')
  })
})
