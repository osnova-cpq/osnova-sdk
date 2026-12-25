import { afterEach, describe, expect, it } from 'vitest'
import { $, $$, click, KEY, mount, settle, stack, text } from './helpers'

afterEach(() => { document.body.replaceChildren() })

describe('the element, first load', () => {
  it('loads the catalog with the publishable key, evaluates once and draws the questions', async () => {
    const s = stack()
    const el = await mount(s)
    expect(s.evaluates).toHaveLength(1)
    const headers = new Headers((s.calls[0]!.init as RequestInit).headers)
    expect(headers.get('authorization')).toBe(`Bearer ${KEY}`)
    expect($$(el, 'fieldset.question').length + $$(el, 'select').length).toBeGreaterThan(0)
    expect(text(el)).toContain('Size')
    expect(text(el)).toContain('Make the remaining choices to see the price.')
  })

  it('sends every request without cookies or page credentials', async () => {
    const s = stack()
    await mount(s)
    for (const c of s.calls) expect((c.init as RequestInit).credentials).toBe('omit')
  })

  it('refuses a secret key before sending anything, and says so', async () => {
    const s = stack()
    const seen: any[] = []
    const el = await mount(s, { key: 'osn_sk_live_abc' }, (e) => e.addEventListener('osnova-error', (ev: any) => seen.push(ev.detail)))
    expect(s.fetch).not.toHaveBeenCalled()
    expect(seen[0].code).toBe('KEY_KIND_NOT_ALLOWED')
    expect(seen[0].during).toBe('setup')
    expect(text(el)).toContain('publishable key')
  })

  it('says what is missing when the catalog or address is absent', async () => {
    const s = stack()
    const el = await mount(s, { catalog: '' })
    expect(text(el)).toContain('catalog attribute')
    expect(s.fetch).not.toHaveBeenCalled()
  })
})

describe('answers, availability and events', () => {
  it('sends a chosen option, shows the price the engine returns and fires osnova-change then osnova-complete once', async () => {
    const s = stack()
    const changes: any[] = []
    const completes: any[] = []
    const el = await mount(s, {}, (e) => {
      e.addEventListener('osnova-change', (ev: any) => changes.push(ev.detail))
      e.addEventListener('osnova-complete', (ev: any) => completes.push(ev.detail))
    })
    const baseline = changes.length
    for (const code of ['small', 'steel', 'cover']) {
      const input = $$(el, 'input').find((i) => (i as HTMLInputElement).value === code) as HTMLInputElement
      click(input)
      await settle()
    }
    expect(changes.length).toBeGreaterThan(baseline)
    expect(completes).toHaveLength(1)
    expect(completes[0].total).toEqual({ currency: 'EUR', minor: '123450', formatted: '€1,234.50' })
    expect(completes[0].link).toContain('s=')
    expect(text(el)).toContain('€1,234.50')
    const last = s.evaluates.at(-1)!
    expect(last.selections).toEqual(expect.arrayContaining([[0, 0], [1, 2], [2, 4]]))
  })

  it('keeps an unavailable option on screen, aria-disabled, with the engine reason, and sends nothing when it is clicked', async () => {
    const s = stack()
    const el = await mount(s)
    click($$(el, 'input').find((i) => (i as HTMLInputElement).value === 'small') as HTMLInputElement)
    await settle()
    const plastic = $$(el, 'input').find((i) => (i as HTMLInputElement).value === 'plastic') as HTMLInputElement
    expect(plastic.getAttribute('aria-disabled')).toBe('true')
    expect(text(el)).toContain('Not available with Small.')
    const before = s.evaluates.length
    click(plastic)
    await settle()
    expect(s.evaluates).toHaveLength(before)
  })

  it('draws the Ukrainian interface and Ukrainian money for locale uk', async () => {
    const s = stack()
    const el = await mount(s, { locale: 'uk' })
    expect(text(el)).toContain('Ціна')
    for (const code of ['small', 'steel', 'cover']) { click($$(el, 'input').find((i) => (i as HTMLInputElement).value === code) as HTMLInputElement); await settle() }
    expect(text(el)).toContain('1 234,50 €')
  })

  it('opens from an initial link: its choices are in the first request', async () => {
    const s = stack()
    await mount(s, { link: 's=0.1,1.3' })
    expect(s.evaluates[0]!.selections).toEqual(expect.arrayContaining([[0, 1], [1, 3]]))
  })

  it('reports an evaluate failure as osnova-error with the buyer sentence, not the server text', async () => {
    const s = stack({ evaluateResponse: () => new Response(JSON.stringify({ error: 'MALFORMED_REQUEST', message: 'boom' }), { status: 400, headers: { 'content-type': 'application/json' } }) })
    const seen: any[] = []
    const el = await mount(s, {}, (e) => e.addEventListener('osnova-error', (ev: any) => seen.push(ev.detail)))
    await settle(50)
    expect(seen.length).toBeGreaterThan(0)
    expect(seen[0].during).toBe('evaluate')
    expect(seen[0]).not.toHaveProperty('requestId')
    expect(text(el)).not.toContain('boom')
  })

  it.each(['load', 'evaluate'] as const)('osnova-error carries the x-request-id of the reply that failed (%s)', async (during) => {
    const refusal = () => new Response(JSON.stringify({ error: 'MALFORMED_REQUEST', message: 'x' }), { status: 400, headers: { 'content-type': 'application/json', 'x-request-id': `req-${during}` } })
    const s = stack({ evaluateResponse: refusal })
    const scripted = s.fetch.getMockImplementation() as typeof fetch
    if (during === 'load') s.fetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => (String(input).includes('/v1/catalog/') ? refusal() : scripted(input, init)))
    const seen: any[] = []
    await mount(s, {}, (e) => e.addEventListener('osnova-error', (ev: any) => seen.push(ev.detail)))
    await settle(50)
    expect(seen[0]).toMatchObject({ during, status: 400, requestId: `req-${during}` })
  })
})
