import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import visuals from '../../api-types/examples/catalog-document-visuals.json' with { type: 'json' }
import { sheetPixels } from '../src/download'
import type { DrawingEngine } from '../src/drawing'
import { MEDIA_CSS } from '../src/media-styles'
import { CSS } from '../src/styles'
import { $, $$, click, defaultReply, mount, settle, stack, text } from './helpers'

// The one panel of pictures and drawings (rule 278): the order of its views, the view without a picture, the minimised state, the
// enlarged view, the downloads and the narrow layout. The resolver is the real one; the drawing engine is a stand-in.
const resolver = createRequire(import.meta.url)('../../visual-manifest/npm/pkg-node/visual_resolver.js')
const PICTURE = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#c00"/></svg>')
const SHA = createHash('sha256').update(PICTURE).digest('hex')
const SHEET = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20000 14000"><rect width="4" height="4"/></svg>'

function catalog(change: (doc: any) => void = () => undefined) {
  const doc = JSON.parse(JSON.stringify(visuals))
  Object.assign(doc.visuals.media[0], { sha256: SHA, format: 'svg', bytes: PICTURE.length })
  doc.product_drawing = { kind: 'wardrobe', gen: 1, bindings: {} }
  change(doc)
  return doc
}
const complete = (req: Record<string, any>) => ({ ...defaultReply(req), complete: true })

function engine() {
  const calls: { mode: string; view: string | null | undefined }[] = []
  const e: DrawingEngine = {
    families_json: () => JSON.stringify([{ kind: 'wardrobe', v: 1, views: [{ id: 'front', label_en: 'Front', label_uk: 'Фасад' }, { id: 'plan', label_en: 'Plan', label_uk: 'План' }] }]),
    collect_facts_json: () => '{}',
    execute_drawing: (_m, _f, mode, _l, _s, view) => {
      calls.push({ mode, view })
      return JSON.stringify({ status: 'ok', svg: SHEET, metadata: { alt_text: 'A wardrobe', views: [{}] } })
    },
  }
  return Object.assign(e, { calls })
}

const open = async (doc: any = catalog(), e: DrawingEngine = engine(), attrs: Record<string, string> = {}, setup?: (el: any) => void) => {
  const s = stack({ document: doc, reply: complete, assets: { [SHA]: PICTURE } })
  const el = await mount(s, attrs, (x) => {
    x.resolverLoader = async () => resolver
    x.drawingLoader = async () => e
    setup?.(x)
  })
  await settle(80)
  return { el, s }
}
const tabs = (el: HTMLElement) => $$(el, 'section.media .tab').map((x) => x.textContent)
const button = (el: HTMLElement, name: string) => $$(el, 'section.media button').find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name) as HTMLButtonElement
const pick = (el: HTMLElement, value: string) => click($$(el, 'input').find((i) => (i as HTMLInputElement).value === value) as HTMLInputElement)

let n = 0
const revoked: string[] = []
const saved: { href: string; name: string }[] = []
beforeEach(() => {
  n = 0
  revoked.length = saved.length = 0
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => `blob:test/${++n}`, revokeObjectURL: (u: string) => { revoked.push(u) } }))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push({ href: this.href, name: this.download }) })
  // jsdom has no modal dialogs
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
})
afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the panel of pictures and drawings', () => {
  it('lists the pictures first, then the drawing, and shows one at a time', async () => {
    const { el } = await open()
    const title = catalog().visuals.combination_views[0].title
    await vi.waitFor(() => expect(tabs(el).length).toBe(3))
    expect(tabs(el)).toEqual([title, 'Front', 'Plan'])
    expect($$(el, 'section.media figure').length).toBe(1)
    expect($(el, 'section.media figure')!.getAttribute('part')).toBe('picture')
    expect($(el, 'section.media')!.textContent).toContain(title)
    click($$(el, 'section.media .tab')[1]!)
    await settle(40)
    expect($$(el, 'section.media figure').length).toBe(1)
    expect($(el, 'section.media figure')!.getAttribute('part')).toBe('drawing')
    expect($(el, 'figure img')!.getAttribute('alt')).toBe('A wardrobe')
  })

  it('leaves out a view the author allows to be blank while it has no picture, shows the drawing, and brings the picture back', async () => {
    const doc = catalog((d) => {
      const v = d.visuals.combination_views[0]
      v.allow_blank = true
      delete v.slots[0].base
    })
    const { el } = await open(doc)
    const first = tabs(el)
    pick(el, 'small')
    await settle(60)
    const small = tabs(el)
    pick(el, 'large')
    await settle(60)
    const large = tabs(el)
    expect(first).toContain('Front')
    // exactly one of the two sizes has a picture
    expect([small.length, large.length].sort()).toEqual([2, 3])
    pick(el, small.length === 2 ? 'small' : 'large')
    await settle(60)
    expect($(el, 'section.media figure')!.className).toBe('drawing')
    expect($(el, 'section.media figure img')).not.toBeNull()
    pick(el, small.length === 2 ? 'large' : 'small')
    await settle(60)
    expect($(el, 'section.media figure')!.className).toBe('picture')
  })

  it('draws no empty panel for a catalog whose pictures are only on its options', async () => {
    const doc = catalog((d) => {
      delete d.product_drawing
      delete d.visuals
      d.options[0].image = { sha256: SHA, kind: 'svg', bytes: PICTURE.length, alt: 'x' }
    })
    const { el } = await open(doc)
    expect($(el, 'section.media')!.hidden).toBe(true)
    expect(($(el, 'img[data-sha]') as HTMLImageElement).src).toMatch(/^blob:/)
  })

  it('keeps the drawing within reach when the picture resolver cannot be loaded', async () => {
    const { el } = await open(catalog(), engine(), {}, (x) => { x.resolverLoader = async () => { throw new Error('INTERNAL') } })
    expect(text(el)).toContain('The picture could not be shown.')
    click(button(el, 'Plan'))
    await settle(40)
    expect($(el, 'figure.drawing img')).not.toBeNull()
  })

  it('says so in one sentence and one event when its own file cannot be loaded, and the questions still work', async () => {
    const errors: any[] = []
    const { el, s } = await open(catalog(), engine(), {}, (x) => {
      x.mediaLoader = async () => { throw new Error('INTERNAL_DIAG') }
      x.addEventListener('osnova-error', (e: CustomEvent) => errors.push(e.detail))
    })
    expect(text(el)).toContain('The picture could not be shown.')
    expect(text(el)).not.toContain('INTERNAL_DIAG')
    expect(errors.map((e) => [e.code, e.during])).toEqual([['WASM_LOAD_FAILED', 'visuals']])
    pick(el, 'small')
    await settle()
    expect(s.evaluates.at(-1)!.selections).toContainEqual([0, 0])
  })

  it('fills the frame with a photo of nearly its shape, and shows any other photo and every drawing whole', async () => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => 330)
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(() => 260)
    let [width, height] = [1200, 900]
    vi.stubGlobal('Image', class { src = ''; get naturalWidth() { return width } get naturalHeight() { return height } decode() { return Promise.resolve() } })
    const { el } = await open()
    expect($(el, 'figure')!.classList.contains('fill')).toBe(true)
    click(button(el, 'Front'))
    await settle(60)
    expect($(el, 'figure')!.className).toBe('drawing')
    document.body.replaceChildren()
    ;[width, height] = [600, 1200]
    const tall = await open()
    expect($(tall.el, 'figure')!.classList.contains('fill')).toBe(false)
  })

  it('leaves the note in brackets off the button, keeps it in the tooltip and the enlarged view, and never makes two names alike', async () => {
    const titled = (...titles: string[]) => catalog((d) => {
      d.visuals.combination_views = titles.map((title, idx) => ({ ...JSON.parse(JSON.stringify(d.visuals.combination_views[0])), idx, title }))
    })
    const names = (el: any) => $$(el, '.tab').map((b) => b.textContent)
    const { el } = await open(titled('View (size is indicative)'))
    expect(names(el)).toEqual(['View', 'Front', 'Plan'])
    expect($(el, '.tab')!.title).toBe('View (size is indicative)')
    click($(el, '[data-focus=media-enlarge]')!)
    await settle()
    expect($(el, 'dialog.zoom')!.textContent).toContain('View (size is indicative)')
    document.body.replaceChildren()
    const both = await open(titled('View (day)', 'View (night)'))
    expect(names(both.el).slice(0, 2)).toEqual(['View (day)', 'View (night)'])
  })

  it('enlarges by a click on the picture too, and gives the focus to the button when closed', async () => {
    const { el } = await open()
    click($(el, 'section.media figure img')!)
    await settle()
    const dialog = $(el, 'dialog.zoom') as HTMLDialogElement
    expect(dialog).not.toBeNull()
    dialog.dispatchEvent(new Event('close'))
    expect(el.shadowRoot!.activeElement).toBe($(el, '[data-focus=media-enlarge]'))
  })

  it('minimises to a strip and back with one button that keeps the focus', async () => {
    const { el } = await open()
    const b = button(el, 'Minimise the product view')
    b.focus()
    click(b)
    expect($(el, 'section.media figure')).toBeNull()
    expect($(el, '.media-strip img')).not.toBeNull()
    const back = button(el, 'Show the product view')
    expect(back.getAttribute('aria-expanded')).toBe('false')
    expect(el.shadowRoot!.activeElement).toBe(back)
    pick(el, 'small') // a reply redraws the questions, not the choice to minimise
    await settle(60)
    expect($(el, 'section.media figure')).toBeNull()
    click(button(el, 'Show the product view'))
    expect($(el, 'section.media figure img')).not.toBeNull()
  })

  it('keeps the same image and the focus of its buttons when the questions are redrawn', async () => {
    const { el } = await open(catalog((d) => { delete d.visuals }))
    const img = $(el, 'figure.drawing img')
    button(el, 'Enlarge drawing').focus()
    el.setAttribute('basket', '')
    el.basketLoader = () => import('../src/basket-entry')
    await settle(40)
    expect($(el, 'figure.drawing img')).toBe(img)
    expect(el.shadowRoot!.activeElement?.getAttribute('data-focus')).toBe('media-enlarge')
  })

  it('enlarges the picture in a dialog a redraw does not close, and gives the focus back', async () => {
    const { el } = await open()
    click(button(el, 'Enlarge picture'))
    const dialog = $(el, 'dialog') as HTMLDialogElement
    expect(dialog.open).toBe(true)
    expect(dialog.querySelector('img')!.src).toBe(($(el, 'figure img') as HTMLImageElement).src)
    const img = dialog.querySelector('img')!
    Object.defineProperty(img, 'clientWidth', { value: 400 })
    click(dialog.querySelector('[aria-label="Zoom in"]') as HTMLElement)
    expect(img.style.width).toBe('500px')
    click(dialog.querySelector('[aria-label="Reset view"]') as HTMLElement)
    expect(img.style.width).toBe('')
    el.setAttribute('locale', 'uk')
    await settle()
    expect($(el, 'dialog')).toBe(dialog)
    dialog.close()
    expect($(el, 'dialog')).toBeNull()
    expect(el.shadowRoot!.activeElement?.getAttribute('data-focus')).toBe('media-enlarge')
  })

  it('emits cancelable osnova-download with the blob of a drawing, and skips <a download> when prevented', async () => {
    const e = engine()
    const { el: el2 } = await open(catalog((d) => { delete d.visuals }), e)
    const svgDownloads: { filename: string; mimeType: string; text: string }[] = []
    el2.addEventListener('osnova-download', (ev: Event) => {
      const ce = ev as CustomEvent<{ filename: string; mimeType: string; blob: Blob }>
      expect([ce.bubbles, ce.composed, ce.cancelable]).toEqual([true, true, true])
      ce.preventDefault()
      svgDownloads.push({ filename: ce.detail.filename, mimeType: ce.detail.mimeType, text: String(ce.detail.blob.size) })
    })
    click(button(el2, 'Download drawing, SVG'))
    await settle()
    expect(saved).toEqual([])
    expect(svgDownloads).toHaveLength(1)
    expect(svgDownloads[0]).toMatchObject({ filename: 'drawing-front.svg', mimeType: 'image/svg+xml;charset=utf-8' })
    expect(Number(svgDownloads[0]!.text)).toBeGreaterThan(0)
  })

  it("offers no download of the owner's picture, its own or an external one, and still enlarges it", async () => {
    const { el } = await open()
    const files = () => el.shadowRoot!.querySelectorAll('[part~=media] .tools [data-focus]')
    expect([...files()].map((b) => b.getAttribute('data-focus'))).toEqual(['media-enlarge'])
    pick(el, 'large') // the fixture's second picture is on another server
    await settle(60)
    expect(($(el, 'figure img') as HTMLImageElement).src).toMatch(/^https:/)
    expect([...files()].map((b) => b.getAttribute('data-focus'))).toEqual(['media-enlarge'])
    click(button(el, 'Enlarge picture'))
    expect($(el, 'dialog')?.querySelector('a,[download],[aria-label*="ownload"]')).toBeNull()
    expect(saved).toEqual([])
  })

  it('saves the whole preview sheet as SVG and leaves the drawing on screen alone', async () => {
    const e = engine()
    const { el } = await open(catalog((d) => { delete d.visuals }), e)
    const src = ($(el, 'figure img') as HTMLImageElement).src
    click(button(el, 'Download drawing, SVG'))
    await settle()
    expect(saved.map((x) => x.name)).toEqual(['drawing-front.svg'])
    expect(e.calls.at(-1)).toEqual({ mode: 'preview', view: undefined })
    expect(revoked).not.toContain(src)
    expect(($(el, 'figure img') as HTMLImageElement).src).toBe(src)
  })

  it('says one plain sentence when the PNG cannot be made', async () => {
    vi.stubGlobal('Image', class { onerror?: () => void; set src(_: string) { setTimeout(() => this.onerror?.()) } })
    const { el } = await open(catalog((d) => { delete d.visuals }))
    click(button(el, 'Download drawing, PNG'))
    await settle(20)
    expect(saved).toEqual([])
    expect(text(el)).toContain('Could not prepare the file right now.')
  })

  it('shows the view a step names when the step opens', async () => {
    const doc = catalog((d) => {
      d.visuals.combination_views.push({ ...JSON.parse(JSON.stringify(d.visuals.combination_views[0])), idx: 1, title: 'Inside' })
      const step = (id: string, view: number | null, features: number[]) => ({ id, title: id, help: null, default_view: view, sections: [{ id, title: '', help: null, groups: [{ id, title: '', help: null, features: features.map((f) => ({ feature_idx: f, control: null })) }] }] })
      d.layout = { steps: [step('one', null, [0]), step('two', 1, [1, 2, 3])] }
    })
    const { el } = await open(doc)
    expect(button(el, 'Finish').getAttribute('aria-pressed')).toBe('true')
    click($(el, '[data-focus=next]')!)
    await settle(40)
    expect(button(el, 'Inside').getAttribute('aria-pressed')).toBe('true')
    // the pressed button names the view: its title is not said again under the picture
    expect($(el, '.media-stage')!.textContent).not.toContain('Inside')
    // the buyer's own choice stays while the step does
    click(button(el, 'Plan'))
    pick(el, 'steel')
    await settle(60)
    expect(button(el, 'Plan').getAttribute('aria-pressed')).toBe('true')
  })
  it('defers drawingLoader until the first picture finishes when on-screen pictures exist, and loads immediately for drawing-only catalogs', async () => {
    let release!: () => void
    const held = new Promise<void>((r) => { release = r })
    const deferredLoad = vi.fn(async () => engine())
    const s = stack({ document: catalog(), reply: complete, assets: { [SHA]: PICTURE } })
    const origFetch = s.fetch.getMockImplementation() as typeof fetch
    s.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes(SHA)) await held
      return origFetch(input, init)
    })
    const el = await mount(s, {}, (x) => {
      x.resolverLoader = async () => resolver
      x.drawingLoader = deferredLoad
    })
    await settle(60)
    expect(deferredLoad).not.toHaveBeenCalled()
    release()
    await settle(60)
    expect(deferredLoad).toHaveBeenCalledTimes(1)
    expect(tabs(el)).toContain('Front')

    const immediateLoad = vi.fn(async () => engine())
    await open(catalog((d) => { delete d.visuals }), engine(), {}, (x) => { x.drawingLoader = immediateLoad })
    expect(immediateLoad).toHaveBeenCalledTimes(1)
  })
})

describe('the narrow layout', () => {
  const narrow = async (width: number) => {
    let measured = width
    const observers: (() => void)[] = []
    vi.stubGlobal('ResizeObserver', class { constructor(readonly tell: () => void) { observers.push(tell) } observe() { this.tell() } disconnect() { /* nothing */ } })
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => measured)
    const { el } = await open()
    return { el, resize: (w: number) => { measured = w; for (const tell of observers) tell() } }
  }

  it('puts the product first and the price and the way on last, by the width of the element', async () => {
    const { el, resize } = await narrow(380)
    const layout = () => $(el, '.layout')!
    expect(layout().className).toBe('layout narrow')
    expect([...layout().children].map((c) => c.getAttribute('part') ?? c.className)).toEqual(['media', 'main', 'price', 'nav'])
    resize(900)
    expect(layout().className).toBe('layout wide')
    expect([...layout().children].map((c) => c.className)).toEqual(['main', 'aside'])
    expect($(el, 'figure img')).not.toBeNull()
  })

  it('shows the engine’s total beside the way on', async () => {
    const { el } = await narrow(380)
    for (const code of ['small', 'steel', 'cover']) { pick(el, code); await settle() }
    expect($(el, '.nav .sum')!.textContent).toBe($(el, '[part=total]')!.textContent)
  })
})

describe('the review step', () => {
  it('speaks of a quote request only when the element can send one', async () => {
    const { el } = await open()
    const review = async () => { click($(el, '[data-focus=next]')!); await settle(20) }
    await review()
    expect(text(el)).toContain('then request a quote')
    el.removeAttribute('key')
    await settle(80)
    await review()
    expect(text(el)).toContain('Check your configuration.')
    expect(text(el)).not.toMatch(/request a quote/i)
  })
})

describe('files', () => {
  it('gives a sheet its 300 DPI size', () => {
    expect(sheetPixels(SHEET)).toEqual([2362, 1654])
    expect(sheetPixels('<svg/>')).toEqual([2000, 1400])
  })
})

describe('media geometry reservation (CLS)', () => {
  it('gives the frame one height before, during and after a picture, without contain:size', () => {
    expect(MEDIA_CSS).toMatch(/\.media figure\{[^}]*aspect-ratio:4\/3/)
    expect(MEDIA_CSS).toMatch(/\.media figure img\{[^}]*height:100%;min-height:0;object-fit:contain/)
    expect(MEDIA_CSS).toContain('.narrow .media figure{aspect-ratio:auto;height:30vh;height:30dvh;min-height:7rem}')
    // the panel before media.js has drawn it keeps the same frame, and room for the row of names
    expect(CSS).toContain('.media:empty::before{content:"";aspect-ratio:4/3;margin-bottom:2.75rem}')
    expect(CSS).toContain('.narrow>.media:empty::before{aspect-ratio:auto;height:30vh;height:30dvh;min-height:7rem}')
    for (const css of [CSS, MEDIA_CSS]) {
      expect(css).not.toMatch(/contain\s*:\s*[^;]*\bsize\b/)
      expect(css).not.toMatch(/content-visibility\s*:\s*auto/)
    }
  })

  it('renders media panel, picture, and drawing with zero inline style attributes and preserved ::part names', async () => {
    const { el } = await open()
    expect($(el, 'section.media')!.getAttribute('part')).toBe('media')
    expect($(el, 'section.media figure')!.getAttribute('part')).toBe('picture')
    expect(el.shadowRoot!.innerHTML).not.toMatch(/\sstyle=/i)
    click($$(el, 'section.media .tab')[1]!)
    await settle(40)
    expect($(el, 'section.media figure')!.getAttribute('part')).toBe('drawing')
    expect(el.shadowRoot!.innerHTML).not.toMatch(/\sstyle=/i)
  })
})
