import { afterEach, describe, expect, it } from 'vitest'
import numbers from '../../api-types/examples/catalog-document-numbers.json' with { type: 'json' }
import texts from '../../api-types/examples/catalog-document-texts.json' with { type: 'json' }
import conditions from '../../api-types/examples/catalog-document-conditions.json' with { type: 'json' }
import { $, $$, click, defaultReply, mount, settle, stack, text, type } from './helpers'

afterEach(() => {
  document.body.replaceChildren()
})
const go = async (el: HTMLElement, label: string) => {
  click($$(el, 'button').find((b) => b.textContent === label) as HTMLElement)
  await settle()
}
const base = { v: 1, ruleset_version: 'a'.repeat(32), notices: { entries: [], truncated: false }, nested: [], defaults_applied: [] }
const textsReply = (req: any) => {
  const on = (req.selections ?? []).some((x: [number, number]) => x[1] === 1)
  return { ...base, status: 'valid', complete: false, can_finalize: false, domains: [[0, [0, 1]]], chosen: [], hidden: { features: [], numbers: [], texts: on ? [] : [0, 1] }, missing: { features: [], truncated: false } }
}
const refuse = (code: string, field: string) => new Response(JSON.stringify({ error: code, field, message: 'raw server text' }), { status: 400, headers: { 'content-type': 'application/json' } })

describe('steps from the catalog layout', () => {
  it('draws the stepper from the layout, moves with Next and Back, and ends in Review', async () => {
    const s = stack({ document: numbers })
    const el = await mount(s)
    const steps = $$(el, 'button.step').map((b) => b.textContent)
    expect(steps[0]).toBe('Size and material') // the title alone, without a number
    expect(steps.at(-1)).toContain('Review')
    expect($$(el, 'button.step')[0]!.getAttribute('aria-current')).toBe('step')
    await go(el, 'Next')
    expect($$(el, 'button.step')[1]!.getAttribute('aria-current')).toBe('step')
    await go(el, 'Back')
    expect($$(el, 'button.step')[0]!.getAttribute('aria-current')).toBe('step')
  })

  it('draws one step with every question when the catalog has no layout', async () => {
    const el = await mount(stack())
    expect($$(el, 'button.step')).toHaveLength(0)
    expect(text(el)).toContain('Size')
    expect(text(el)).toContain('Material')
  })
})

describe('number, date and time questions', () => {
  // the numbers fixture puts its number questions in the last step: open it by its stepper button
  async function open(s: ReturnType<typeof stack>, id = '#n-0') {
    const el = await mount(s)
    for (let i = 0; i < 6 && !$(el, id); i++) await go(el, 'Next')
    return el
  }

  it('turns typed digits into the integer in the question scale and sends it after a pause', async () => {
    const s = stack({ document: numbers })
    const el = await open(s)
    type($(el, '#n-0') as HTMLInputElement, '250')
    expect(s.evaluates.every((r) => !(r.numbers ?? []).length)).toBe(true)
    await settle(820)
    expect(s.evaluates.at(-1)!.numbers).toEqual([[0, 250]])
  })

  it('does not send text that is not a number and says what to enter', async () => {
    const s = stack({ document: numbers })
    const el = await open(s)
    const before = s.evaluates.length
    type($(el, '#n-0') as HTMLInputElement, '12x')
    await settle(450)
    expect(s.evaluates).toHaveLength(before)
    expect(text(el)).toContain('digits only')
  })

  it('sends a date as days since 1970-01-01 and a time as minutes, using native pickers', async () => {
    // the fixture's layout places only two of the four number questions: without it every question is drawn
    const { layout: _layout, ...flat } = numbers as any
    const s = stack({ document: flat })
    const el = await open(s, '#n-2')
    const date = $(el, '#n-2') as HTMLInputElement
    expect(date.type).toBe('date')
    type(date, '2027-01-15')
    const time = $(el, '#n-3') as HTMLInputElement
    expect(time.type).toBe('time')
    type(time, '09:30')
    await settle(820)
    const sent = s.evaluates.at(-1)!
    expect(sent.numbers).toEqual(expect.arrayContaining([[2, 20833], [3, 570]]))
    expect(sent.today).toBeTypeOf('number')
  })

  it('shows the sentence for a number the engine refuses, beside its own field', async () => {
    const s = stack({ document: numbers, evaluateResponse: (b) => ((b.numbers ?? []).some((n: [number, number]) => n[0] === 0 && n[1] > 400) ? refuse('NUMBER_OUT_OF_RANGE', 'numbers[0]') : null) })
    const el = await open(s)
    type($(el, '#n-0') as HTMLInputElement, '9000')
    await settle(850)
    const t = text(el)
    expect(t).toContain('Enter a value from 100 to 400 mm.')
    expect(t).not.toContain('raw server text')
    expect(t).not.toContain('NUMBER_OUT_OF_RANGE')
  })

  it('keeps the typed text and the focus in the field while the reply redraws it', async () => {
    const s = stack({ document: numbers })
    const el = await open(s)
    const width = $(el, '#n-0') as HTMLInputElement
    width.focus()
    type(width, '25')
    await settle(450)
    const again = $(el, '#n-0') as HTMLInputElement
    expect(again.value).toBe('25')
    expect(el.shadowRoot!.activeElement).toBe(again)
  })
})

describe('text questions', () => {
  it('sends the text after a pause, shows its count and shows the engine refusal as a sentence', async () => {
    const s = stack({ document: texts, reply: textsReply, evaluateResponse: (b) => ((b.texts ?? []).some((t: [number, string]) => t[1].includes('$')) ? refuse('TEXT_INVALID', 'texts[0]') : null) })
    const el = await mount(s)
    click($$(el, 'input[type=checkbox]')[0] as HTMLElement) // engraving on: the engine then shows the text questions
    await settle()
    type($(el, '#t-0') as HTMLInputElement, 'Hello')
    await settle(680)
    expect(s.evaluates.at(-1)!.texts).toEqual([[0, 'Hello']])
    expect(text(el)).toContain('5 of 24 characters')
    type($(el, '#t-0') as HTMLInputElement, 'Hello $')
    await settle(700)
    expect(text(el)).toContain('Enter letters, digits and spaces (up to 24 characters).')
    expect($(el, '#t-1')!.tagName).toBe('TEXTAREA')
  })
})

describe('questions the engine hides', () => {
  it('leaves a conditional question out until the engine says it applies', async () => {
    const s = stack({
      document: conditions,
      reply: (req) => {
        const r = defaultReply(req)
        const small = (req.selections ?? []).some((x: [number, number]) => x[1] === 0)
        r.hidden = { features: small ? [] : [1], numbers: [] }
        return r
      },
    })
    const el = await mount(s)
    expect(text(el)).not.toContain('Material')
    click($$(el, 'input').find((i) => (i as HTMLInputElement).value === 'small') as HTMLInputElement)
    await settle()
    expect(text(el)).toContain('Material')
    click($$(el, 'input').find((i) => (i as HTMLInputElement).value === 'large') as HTMLInputElement)
    await settle()
    expect(text(el)).not.toContain('Material')
  })
})

describe('multiple choices and the review step', () => {
  it('offers "finished choosing" for a set and sends finish', async () => {
    const s = stack()
    const el = await mount(s)
    click($$(el, 'input').find((i) => (i as HTMLInputElement).value === 'cover') as HTMLInputElement)
    await settle()
    const fin = $$(el, 'input[type=checkbox]').find((i) => (i.getAttribute('data-focus') ?? '').endsWith('-fin')) as HTMLInputElement
    expect(fin).toBeTruthy()
    click(fin)
    await settle()
    expect(s.evaluates.at(-1)!.finished).toEqual([2])
  })

  it('shows the engine conflict in words on the review step', async () => {
    const s = stack({ document: numbers, reply: () => ({ ...base, status: 'invalid', can_finalize: false, truncated: false, conflicts: [{ selections: [[0, 0], [1, 3]], rules: [], empty_feature: 1, truncated: false, severity: 'error' }] }) })
    const el = await mount(s)
    click($$(el, 'button.step').at(-1) as HTMLElement)
    await settle()
    expect(text(el)).toContain('cannot go together')
    expect(text(el)).toContain('Size: Small')
  })

  it('A4: renders unit suffix beside number input, help text, default placeholder, blur flush, text constraint hint, and multi-choice limits', async () => {
    const customDoc = structuredClone(numbers) as any
    customDoc.numbers[0].help = 'Measure the clear opening.'
    customDoc.numbers[0].default = 250
    const s = stack({ document: customDoc })
    const el = await mount(s)
    for (let i = 0; i < 6 && !$(el, '#n-0'); i++) await go(el, 'Next')
    // Multi-choice limits hint on Extras step
    expect(text(el)).toContain('Choose 1 to 2.')
    const input = $(el, '#n-0') as HTMLInputElement
    expect(input.placeholder).toBe('250')
    expect(text(el)).toContain('Measure the clear opening.')
    expect($(el, '.unit')?.textContent).toBe('mm')
    // Typing and blurring flushes immediately without waiting 300ms
    type(input, '300')
    input.dispatchEvent(new Event('blur'))
    await settle(30)
    expect(s.evaluates.at(-1)!.numbers).toEqual([[0, 300]])

    // Text constraint hint + Ukrainian switch
    const el2 = await mount(stack({ document: texts, reply: textsReply }), { locale: 'en' })
    click($$(el2, 'input[type=checkbox]')[0] as HTMLElement)
    await settle()
    expect(text(el2)).toContain('Up to 24 characters (letters, digits and spaces).')
    el2.setAttribute('locale', 'uk')
    await settle()
    expect(text(el2)).toContain('До 24 символів (літери, цифри та пробіли).')
    expect(text(el2)).toContain('Якщо залишити порожнім, буде використано «Standard kerbside delivery».')
    el.setAttribute('locale', 'uk')
    await settle()
    expect(text(el)).toContain('Виберіть від 1 до 2.')
  })
})
