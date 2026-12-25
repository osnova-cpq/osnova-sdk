// @vitest-environment jsdom
// A5: Query alternatives via probeFor in the single evaluate request (no explainAnswered follow-ups).
// Step changes re-evaluate only when the new step has uncovered restricted single-choice features; revisiting sends 0 requests.
import doc from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import { afterEach, describe, expect, it } from 'vitest'
import { $, $$, click, mount, settle, stack, text, VERSION } from './helpers'
import { probeFor } from '../src/model'
import { createOsnova } from '@osnova-cpq/client'

const STEPPED = {
  ...doc,
  rules: [
    { idx: 0, kind: 'excludes', severity: 'error', message: 'Small excludes plastic.', if: { feature_idx: 0, option_idx: 0 }, then: { feature_idx: 1, option_idx: 3 } },
  ],
  layout: {
    steps: [
      { id: 's1', title: 'Size', help: null, default_view: null, sections: [{ id: 'sec1', title: '', help: null, groups: [{ id: 'g1', title: '', help: null, features: [{ feature_idx: 0, control: null }] }] }] },
      { id: 's2', title: 'Material', help: null, default_view: null, sections: [{ id: 'sec2', title: '', help: null, groups: [{ id: 'g2', title: '', help: null, features: [{ feature_idx: 1, control: null }] }] }] },
      { id: 's3', title: 'Extras', help: null, default_view: null, sections: [{ id: 'sec3', title: '', help: null, groups: [{ id: 'g3', title: '', help: null, features: [{ feature_idx: 2, control: null }] }] }] },
    ],
  },
}

describe('<osnova-configurator> alternatives via probeFor (A5)', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it('sends alternatives_for in the single evaluate call with no extra explainAnswered request', async () => {
    const s = stack({
      document: STEPPED,
      reply: (req) => ({
        v: 1,
        ruleset_version: VERSION,
        status: 'valid',
        complete: false,
        can_finalize: false,
        domains: [[0, [0]], [1, [2, 3]], [2, [4, 5, 6]], [3, [7, 8]]],
        chosen: [[2, []]],
        defaults_applied: [],
        notices: { entries: [], truncated: false },
        nested: [],
        hidden: { features: [], numbers: [] },
        missing: { features: [1], truncated: false },
        alternatives: [
          { feature: 0, domain: [0], entries: [{ feature: 0, option: 1, reason: 'EXCLUDED_BY_SELECTION', by_feature: 1, by_option: 2, rule: 0 }] },
          { feature: 1, domain: [2], entries: [{ feature: 1, option: 3, reason: 'EXCLUDED_BY_SELECTION', by_feature: 0, by_option: 0, rule: 0 }] },
        ].filter((a) => (req.alternatives_for ?? []).includes(a.feature)),
      }),
    })
    const el = await mount(s, { locale: 'en', link: 'd=1' })
    // Single request on load — no explainAnswered follow-up!
    expect(s.evaluates).toHaveLength(1)
    expect(s.evaluates[0]!.alternatives_for).toEqual([0, 1])

    // Step 1 shows alternative Large as unavailable with its engine reason from alternatives
    const large = $(el, 'input[value="large"]') as HTMLInputElement
    expect(large.getAttribute('aria-disabled')).toBe('true')
    expect(text(el)).toContain('Not available with Steel.')

    // Material (1) of step 2 was asked about in the same request -> opening the step sends nothing
    click($$(el, 'button.step')[1]!)
    await settle(30)
    expect(s.evaluates).toHaveLength(1)
    expect(($(el, 'input[value="plastic"]') as HTMLInputElement).getAttribute('aria-disabled')).toBe('true')
    expect(text(el)).toContain('Not available with Small.')

    // Revisiting step 1 sends 0 requests (already covered)
    click($$(el, 'button.step')[0]!)
    await settle(30)
    expect(s.evaluates).toHaveLength(1)

    // Step 3 has only multi-choice Extras -> probeFor is empty -> sends 0 requests
    click($$(el, 'button.step')[2]!)
    await settle(30)
    expect(s.evaluates).toHaveLength(1)
  })

  it('probeFor returns at most 12 single-choice features named by error rules', async () => {
    const s = stack({ document: STEPPED })
    const osnova = createOsnova({ baseUrl: 'https://api.example.test', fetch: s.fetch as typeof fetch })
    const cat = await osnova.catalog('c0000000-0000-4000-8000-000000000001')
    expect(probeFor(cat, 's1')).toEqual(['size'])
    expect(probeFor(cat, 's2')).toEqual(['material'])
    expect(probeFor(cat, 's3')).toEqual([])
  })

  it('shows unavailable state and reason from alternatives on a dropdown question', async () => {
    const dropdownDoc = {
      ...doc,
      rules: [
        { idx: 0, kind: 'excludes', severity: 'error', message: 'Small excludes plastic.', if: { feature_idx: 0, option_idx: 0 }, then: { feature_idx: 1, option_idx: 3 } },
      ],
      layout: {
        steps: [
          { id: 's1', title: 'Config', help: null, default_view: null, sections: [{ id: 'sec1', title: '', help: null, groups: [{ id: 'g1', title: '', help: null, features: [{ feature_idx: 0, control: 'dropdown' }, { feature_idx: 1, control: 'dropdown' }] }] }] },
        ],
      },
    }
    const s = stack({
      document: dropdownDoc,
      reply: () => ({
        v: 1,
        ruleset_version: VERSION,
        status: 'valid',
        complete: false,
        can_finalize: false,
        domains: [[0, [0]], [1, [2, 3]], [2, [4, 5, 6]], [3, [7, 8]]],
        chosen: [[2, []]],
        defaults_applied: [],
        notices: { entries: [], truncated: false },
        nested: [],
        hidden: { features: [], numbers: [] },
        missing: { features: [1], truncated: false },
        alternatives: [
          { feature: 0, domain: [0], entries: [{ feature: 0, option: 1, reason: 'EXCLUDED_BY_SELECTION', by_feature: 1, by_option: 2, rule: 0 }] },
        ],
      }),
    })
    const el = await mount(s, { locale: 'en', link: 'd=1' })
    const sizeSelect = $(el, 'select[data-focus="q0-sel"]') as HTMLSelectElement
    const largeOpt = [...sizeSelect.options].find((o) => o.value === 'large') as HTMLOptionElement
    expect(largeOpt.disabled).toBe(true)
    expect(largeOpt.textContent).toBe('Large — Not available with Steel.')
  })

  it('lets the engine fill the defaults, so the questions of the step are asked about in the first request', async () => {
    const s = stack({
      document: STEPPED,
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
        ...(req.alternatives_for?.length
          ? { alternatives: req.alternatives_for.map((f: number) => ({ feature: f, domain: [0], entries: [{ feature: f, option: 1, reason: 'EXCLUDED_BY_SELECTION', by_feature: 1, by_option: 2, rule: 0 }] })) }
          : {}),
      }),
    })
    const el = await mount(s, { locale: 'en' })
    expect(s.evaluates).toHaveLength(1)
    expect(s.evaluates[0]!.fill_defaults).toBe(true)
    expect(s.evaluates[0]!.apply_defaults).toBeUndefined()
    expect(s.evaluates[0]!.alternatives_for).toEqual([0, 1])

    click($(el, 'input[value="small"]')!)
    await settle(30)
    expect(s.evaluates).toHaveLength(2)
    expect(s.evaluates[1]!.alternatives_for).toEqual([0, 1])
  })
})
