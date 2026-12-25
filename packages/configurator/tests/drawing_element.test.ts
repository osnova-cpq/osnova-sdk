import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import baseDoc from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import { $, $$, click, defaultReply, mount, settle, stack, text } from './helpers'
import type { DrawingEngine } from '../src/drawing'

// The element's drawing panel over a stand-in engine (the real one is checked in drawing_engine.test.ts and by the browser test):
// what is under test is that the element asks only for `preview`, shows only an <img> from a blob: URL and loads nothing needlessly.
const MAPPING = { kind: 'wardrobe', gen: 1, bindings: {} }
const doc = { ...(baseDoc as any), product_drawing: MAPPING }
const complete = (req: Record<string, any>) => ({ ...defaultReply(req), complete: true })

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4"/></svg>'
const VIEWS = [{ id: 'front', label_en: 'Front', label_uk: 'Фасад' }, { id: 'plan', label_en: 'Plan', label_uk: 'План' }]

type Call = { mode: string; lang: string; view: string | null | undefined; bare?: boolean | undefined }

function engine(result: (call: Call) => object = () => ({ status: 'ok', svg: SVG, metadata: { alt_text: 'A wardrobe', views: [{}] } })) {
  const calls: Call[] = []
  const e: DrawingEngine = {
    families_json: () => JSON.stringify([{ kind: 'wardrobe', v: 1, views: VIEWS }]),
    collect_facts_json: () => '{}',
    execute_drawing: (_m, _f, mode, lang, _svg, view, _meta, bare) => {
      const c = { mode, lang, view, bare }
      calls.push(c)
      return JSON.stringify(result(c))
    },
  }
  return Object.assign(e, { calls })
}

let n = 0
const revoked: string[] = []
beforeEach(() => {
  n = 0
  revoked.length = 0
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => `blob:test/${++n}`, revokeObjectURL: (u: string) => { revoked.push(u) } }))
})
afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

describe('parametric drawing', () => {
  it('loads no engine for a catalog without product_drawing', async () => {
    const loader = vi.fn(async () => engine())
    const el = await mount(stack({ reply: complete }), {}, (e) => { e.drawingLoader = loader })
    await settle(60)
    expect(loader).not.toHaveBeenCalled()
    expect($(el, 'figure.drawing')).toBeNull()
  })

  it('loads the engine once for a catalog with one and draws the preview as an <img> from a blob: URL, never inline SVG', async () => {
    const e = engine()
    const loader = vi.fn(async () => e)
    const el = await mount(stack({ document: doc, reply: complete }), {}, (x) => { x.drawingLoader = loader })
    await settle(80)
    expect(loader).toHaveBeenCalledTimes(1)
    const img = $(el, 'figure.drawing img') as HTMLImageElement
    expect(img.getAttribute('src')).toMatch(/^blob:/)
    expect(img.getAttribute('alt')).toBe('A wardrobe')
    expect($(el, 'figure.drawing')!.getAttribute('part')).toBe('drawing')
    expect(el.shadowRoot!.querySelector('svg:not(.btn > svg)')).toBeNull()
    expect(e.calls.length).toBeGreaterThan(0)
    expect(new Set(e.calls.map((c) => c.mode))).toEqual(new Set(['preview']))
  })

  it('shows a tab for each view of the family and draws the one chosen', async () => {
    const e = engine()
    const el = await mount(stack({ document: doc, reply: complete }), {}, (x) => { x.drawingLoader = async () => e })
    await settle(80)
    const tabs = $$(el, 'section.media .tab')
    expect(tabs.map((t) => t.textContent)).toEqual(['Front', 'Plan'])
    expect(e.calls.at(-1)!.view).toBe('front')
    click(tabs[1]!)
    await settle(40)
    expect(e.calls.at(-1)!.view).toBe('plan')
    expect($$(el, 'section.media .tab')[1]!.getAttribute('aria-pressed')).toBe('true')
  })

  it('revokes the blob URL it replaced and the last one when the element is removed', async () => {
    const e = engine()
    const el = await mount(stack({ document: doc, reply: complete }), {}, (x) => { x.drawingLoader = async () => e })
    await settle(80)
    click($$(el, 'section.media .tab')[1]!)
    await settle(40)
    expect(revoked.length).toBeGreaterThan(0)
    const live = ($(el, 'figure.drawing img') as HTMLImageElement).getAttribute('src')!
    expect(revoked).not.toContain(live)
    el.remove()
    expect(revoked).toContain(live)
  })

  it.each([
    ['incomplete', 'Answer the remaining questions to see the drawing.'],
    ['invalid', 'This combination of choices cannot be drawn. Change a choice to see the drawing.'],
  ])('says %s in one plain sentence, with no image and no engine text', async (status, sentence) => {
    const e = engine(() => ({ status, diagnostics: [{ code: 'SECRET_CODE', message: 'internal text' }] }))
    const el = await mount(stack({ document: doc, reply: complete }), {}, (x) => { x.drawingLoader = async () => e })
    await settle(80)
    expect(text(el)).toContain(sentence)
    expect(text(el)).not.toContain('SECRET_CODE')
    expect(text(el)).not.toContain('internal text')
    expect($(el, 'figure.drawing img')).toBeNull()
  })

  it('asks for the bare drawing beside the questions and the whole sheet for the enlarged view, whose address goes when it closes', async () => {
    const e = engine()
    const el = await mount(stack({ document: doc, reply: complete }), {}, (x) => { x.drawingLoader = async () => e })
    await settle(60)
    expect(e.calls.map((c) => c.bare)).toEqual([true])
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true }
    const small = ($(el, 'figure.drawing img') as HTMLImageElement).getAttribute('src')
    ;($(el, '[data-focus=media-enlarge]') as HTMLElement).click()
    expect(e.calls.at(-1)).toMatchObject({ view: 'front', bare: false })
    const dialog = $(el, 'dialog.zoom') as HTMLDialogElement
    const large = dialog.querySelector('img')!.getAttribute('src')!
    expect(large).not.toBe(small)
    dialog.dispatchEvent(new Event('close'))
    expect(revoked).toContain(large)
    expect(revoked).not.toContain(small)
  })

  it('says the drawing could not be shown when the engine fails to load, and the questions still work', async () => {
    const s = stack({ document: doc, reply: complete })
    const el = await mount(s, {}, (x) => { x.drawingLoader = async () => { throw new Error('offline') } })
    await settle(80)
    expect(text(el)).toContain('The drawing could not be shown.')
    expect($(el, 'figure.drawing img')).toBeNull()
    expect($$(el, 'input').length).toBeGreaterThan(0)
  })

  it('emits a single clean osnova-error when Wasm load or compilation fails, without raw diagnostics', async () => {
    const errors: unknown[] = []
    const docOnlyDrawing = { ...doc, options: doc.options.map((o: any) => ({ ...o, image: null })) }
    const s = stack({ document: docOnlyDrawing, reply: complete })
    const el = await mount(s, {}, (x) => {
      x.addEventListener('osnova-error', (e: Event) => errors.push((e as CustomEvent).detail))
      x.drawingLoader = async () => { throw new Error("Refused to compile WebAssembly because 'wasm-unsafe-eval' is missing; INTERNAL_DIAG") }
    })
    await settle(80)
    expect(errors).toEqual([{
      code: 'WASM_LOAD_FAILED',
      message: 'The drawing could not be shown.',
      retryable: false,
      status: 0,
      during: 'drawing',
    }])
    expect(text(el)).toContain('The drawing could not be shown.')
    expect(text(el)).not.toContain('wasm-unsafe-eval')
    expect(text(el)).not.toContain('INTERNAL_DIAG')
    click($$(el, 'input').find((i) => (i as HTMLInputElement).value === 'small') as HTMLInputElement)
    await settle()
    expect(s.evaluates.at(-1)!.selections).toEqual([[0, 0]])
  })

  it('waits for a complete configuration before asking the engine', async () => {
    const e = engine()
    const el = await mount(stack({ document: doc }), {}, (x) => { x.drawingLoader = async () => e })
    await settle(80)
    expect(e.calls).toEqual([])
    expect(text(el)).toContain('The drawing appears once the configuration is complete.')
  })

  it('redraws in the other language without a request when the locale changes', async () => {
    const s = stack({ document: doc, reply: complete })
    const e = engine()
    const el = await mount(s, {}, (x) => { x.drawingLoader = async () => e })
    await settle(80)
    const evaluates = s.evaluates.length
    el.setAttribute('locale', 'uk')
    await settle(60)
    expect(e.calls.at(-1)!.lang).toBe('uk')
    expect($$(el, 'section.media .tab').map((t) => t.textContent)).toEqual(['Фасад', 'План'])
    expect(s.evaluates.length).toBe(evaluates)
    expect($(el, 'figure.drawing')!.getAttribute('aria-label')).toBe('Креслення')
  })
})
